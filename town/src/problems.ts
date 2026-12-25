import type { Person, RideEvent } from '@blockassist/core';
import { CAST_RIDERS } from '../../app/src/adapters/sim/cast';
import type { Chance } from '../../app/src/adapters/sim/chance';
import type { Roads } from '../../app/src/adapters/sim/trips';
import type { Entry } from '../../app/src/adapters/sim/world';
import type { Places } from '../../app/src/ports';
import type { Calls } from '../protocol';
import type { Court } from './court';
import type { Founded } from './found';
import { drawTimes, longestStory, tell, TOLD, type Tale } from './stories';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** So many are ready when a town opens. One draw in five reaches the person, so once in 16 times this is not enough. */
export const READY = 12;
const FIRST_TOLD = 18 * HOUR; // these rides were at different times of the day
const NEXT_TOLD = 90 * MINUTE;
export const BEFORE_OPENING = drawTimes(0).first + longestStory(FIRST_TOLD);

interface Problem { tale: Tale; reportAt: number; next: number; entry: Entry | null }

export interface ProblemsHost {
  people: Founded;
  places: Places;
  roads: Roads;
  chance: Chance;
  court: Court;
  time(): number;
  book(tale: Tale, rider: Person): Entry;
  perform(entry: Entry, event: RideEvent): void;
  forget(ride: string): void;
}

export type Problems = ReturnType<typeof createProblems>;

/** Problems between played people that wait for neighbors. The town keeps a few ready whose draw is due. */
export function createProblems(host: ProblemsHost, ready: number) {
  const { chance, court, people } = host;
  const all = new Map<string, Problem>();
  let order: number[] = [];

  function nextStory() {
    if (order.length === 0) order = TOLD.map((_, i) => ({ i, by: chance.between(0, 1e6) })).sort((a, b) => a.by - b.by).map(({ i }) => i);
    return TOLD[order.pop()!]!;
  }

  async function start(count: number, reportAt: number, told: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      const pair = { rider: chance.pick(people.riders), driver: chance.pick(people.drivers) };
      const tale = await tell(nextStory(), told, pair, host);
      all.set(tale.trip.ride, { tale, reportAt, next: 0, entry: null });
    }
  }

  const waits = ({ entry }: Problem): boolean => entry?.ride.state === 'panel' && entry.ride.problem!.panel!.phase === 'waiting' && entry.ride.problem!.panel!.round === 0;
  const drawAt = (p: Problem): number => drawTimes(p.reportAt).first;
  const onTheWay = (p: Problem): boolean => p.next < p.tale.events.length || p.entry?.ride.state === 'agreeing' || waits(p);

  async function restock(): Promise<void> {
    const missing = ready - [...all.values()].filter(onTheWay).length;
    if (missing > 0) await start(missing, Math.ceil((host.time() + longestStory(NEXT_TOLD)) / HOUR) * HOUR, NEXT_TOLD);
  }

  function goOn(p: Problem): void {
    const [, event] = p.tale.events[p.next]!;
    p.next += 1;
    if (event === null) {
      const { needs: _, ...person } = chance.pick(CAST_RIDERS);
      p.entry = host.book(p.tale, { ...person, id: p.tale.trip.terms.rider });
      const { story, way } = p.tale;
      p.entry.file = { story: story.id, sketch: way.sketch, plannedSketch: way.plannedSketch, actual: way.actual, mine: 'gone' };
    } else host.perform(p.entry!, event.type === 'driver_accepts' ? { ...event, promisedPickupAt: host.time() + p.entry!.pickupMinutes * MINUTE } : event);
  }

  return {
    /** Before the town opens: everything up to the moment when the draws are due. */
    begin: (opensAt: number): Promise<void> => (ready > 0 ? start(ready, opensAt - drawTimes(0).first, FIRST_TOLD) : Promise.resolve()),
    entries: (): Entry[] => [...all.values()].flatMap((p) => (p.entry ? [p.entry] : [])),
    due: (): { at: number; run: () => void }[] => [...all.values()].flatMap((p) => {
      const next = p.tale.events[p.next];
      return next ? [{ at: p.reportAt + next[0], run: () => goOn(p) }] : [];
    }),
    /** Something is over: what the person never heard of is forgotten, and new problems take its place. */
    async tidy(): Promise<void> {
      for (const [id, { entry }] of all) {
        if (!entry?.ride.settlement || court.knows(entry)) continue;
        all.delete(id);
        host.forget(id);
      }
      if (ready > 0) await restock();
    },
    /** `waits`: the number that the next draw needs is still on its way. */
    async find(): Promise<Calls['findCase']['answer'] & { waits?: number }> {
      const now = host.time();
      let draws = 0;
      for (const p of all.values()) {
        if (!waits(p) || drawAt(p) > now) continue;
        const why = await court.draw(p.entry!);
        if (why === 'waiting') return { draws, ride: null, nextAt: now, why: null, waits: court.numberOf(p.entry!) };
        if (why) return { draws, ride: null, nextAt: null, why };
        draws += 1;
        if (court.invites(p.entry!)) return { draws, ride: p.tale.trip.ride, nextAt: null, why: null };
      }
      await restock();
      return { draws, ride: null, nextAt: this.nextAt(), why: null };
    },
    nextAt(): number | null {
      const now = host.time();
      const times = [...all.values()].filter((p) => onTheWay(p)).map((p) => Math.max(now, drawAt(p)));
      return times.length > 0 ? Math.min(...times) : null;
    },
  };
}

