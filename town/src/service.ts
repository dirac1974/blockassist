import { randomInt } from 'node:crypto';
import type { Calls, Hello, Reply } from '../protocol';
import type { Question } from './asks';
import { openChain } from './chain';
import { READY } from './problems';
import type { Programs } from './programs';
import { ids } from './solana';
import { openTown, TownError, type Town, type TownInput } from './town';

export const MOST_TOWNS = 12; // each has a chain program of its own
export const LIMIT = 100; // with more, a normal computer runs out of memory

export type Service = ReturnType<typeof createService>;
interface Place { town: Promise<Town>; open: Town | null; asked: number; used: number } // `asked`: questions without an answer yet
type Options = Pick<TownInput, 'realNow' | 'random' | 'script' | 'beacons' | 'problems'> & { most?: number; forTests?: boolean };

/** All towns of this computer, one for each person. They live in memory only. */
export function createService(programs: Programs, { most = MOST_TOWNS, forTests = false, ...options }: Options = {}) {
  const places = new Map<string, Place>(); // by person
  let uses = 0;

  /** Ends the town nobody has used for the longest time. Never one with a ride that is not over, or with its app open. */
  function makeRoom(): void {
    if (places.size < most) return;
    const [idle] = [...places].filter(([, p]) => p.open && p.asked === 0 && !p.open.hasOpenRides()).sort(([, a], [, b]) => a.used - b.used);
    if (!idle) throw new TownError('full');
    places.delete(idle[0]);
    idle[1].open!.stop();
  }

  async function use<T>(place: Place, work: (town: Town) => Promise<T>): Promise<T> {
    place.asked += 1;
    try {
      return await work(await place.town.catch(() => { throw new TownError('broken'); }));
    } finally {
      place.asked -= 1;
      place.used = uses += 1;
    }
  }

  async function join(me: string): Promise<Calls['join']['answer']> {
    let place = places.get(me);
    if (!place) {
      makeRoom();
      const chain = openChain();
      const opening: Place = place = { town: openTown({ problems: READY, ...options, chain, programs, me, number: randomInt(2 ** 32) }), open: null, asked: 0, used: 0 };
      places.set(me, place);
      place.town.then((town) => { opening.open = town; }, (error: Error) => {
        console.error(`A town could not be opened: ${error.message}`);
        chain.stop();
        if (places.get(me) === opening) places.delete(me);
      });
    }
    return use(place, (town) => town.info());
  }

  const numbered = (number: number): Place => {
    const place = [...places.values()].find((p) => p.open?.number === number);
    if (!place) throw new TownError('no_town');
    return place;
  };

  function leave(number: number): null {
    if (!forTests) throw new TownError('not_now');
    const place = numbered(number);
    for (const [me, p] of places) if (p === place) places.delete(me);
    place.open!.stop();
    return null;
  }

  const hello: Hello = { protocol: 1, rides: String(ids.rides), jury: String(ids.jury) };

  async function answer(q: Question): Promise<unknown> {
    if (q.call === 'hello') return hello;
    if (q.call === 'join') return join(q.ask.me);
    if (q.call === 'leave') return leave(q.ask.town);
    return use(numbered(q.ask.town), (town) => (town[q.call] as (ask: unknown) => Promise<unknown>)(q.ask));
  }

  return {
    async ask(question: Question): Promise<Reply<Question['call']>> {
      try {
        return { ok: (await answer(question)) as never };
      } catch (error) {
        if (error instanceof TownError) return { error: { code: error.code } };
        console.error(error);
        return { error: { code: 'broken' } };
      }
    },
    async stop(): Promise<void> {
      for (const { town } of places.values()) await town.then((t) => t.stop(), () => {});
      places.clear();
    },
  };
}
