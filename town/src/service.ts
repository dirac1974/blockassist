import { randomInt } from 'node:crypto';
import type { Calls, Hello, Reply } from '../protocol';
import type { Question } from './asks';
import { openChain } from './chain';
import { READY } from './problems';
import type { Programs } from './programs';
import { ids } from './solana';
import { openTown, TownError, type Town, type TownInput } from './town';

const MOST_TOWNS = 12; // each has a chain program of its own

export type Service = ReturnType<typeof createService>;

/** All towns of this computer, one for each person. They live in memory only. */
export function createService(programs: Programs, options: Pick<TownInput, 'realNow' | 'random' | 'script' | 'beacons' | 'problems'> = {}) {
  const towns = new Map<string, Promise<Town>>(); // by person, the one used longest ago first

  async function join(me: string): Promise<Calls['join']['answer']> {
    let town = towns.get(me);
    if (!town) {
      const chain = openChain();
      town = openTown({ problems: READY, ...options, chain, programs, me, number: randomInt(2 ** 32) });
      town.catch((error: Error) => {
        console.error(`A town could not be opened: ${error.message}`);
        chain.stop();
        towns.delete(me);
      });
    }
    towns.delete(me);
    towns.set(me, town);
    const info = await (await town.catch(() => { throw new TownError('broken'); })).info();
    for (const [key, old] of [...towns].slice(0, -MOST_TOWNS)) {
      towns.delete(key);
      void old.then((t) => t.stop(), () => {});
    }
    return info;
  }

  async function numbered(number: number): Promise<Town> {
    for (const opening of towns.values()) {
      const town = await opening.catch(() => null);
      if (town?.number === number) return town;
    }
    throw new TownError('no_town');
  }

  const hello: Hello = { protocol: 1, rides: String(ids.rides), jury: String(ids.jury) };

  async function answer(q: Question): Promise<unknown> {
    if (q.call === 'hello') return hello;
    if (q.call === 'join') return join(q.ask.me);
    const town = await numbered(q.ask.town);
    return (town[q.call] as (ask: unknown) => Promise<unknown>)(q.ask);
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
      for (const town of towns.values()) await town.then((t) => t.stop(), () => {});
      towns.clear();
    },
  };
}
