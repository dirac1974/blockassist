import { clockMs, step } from '@blockassist/core';
import type { LngLat, Person, Place, Problem, Ride, RouteInfo } from '@blockassist/core';
import { areaOf, publicSpotNear } from '../geo/areas';
import { isHeld, takeOffHold } from './oldHolds';
import { NO_NEEDS, isRiding, type Entry, type Part, type SetBack } from './world';

// What a driver's phone forgets of a ride once it is over, however it ended. The pickup is mostly somebody's home. So
// the rider's name and face, both places, the way, and what the rider needed are erased where they are saved, not only
// left out of the pages. What stays: the times, the fare, how far it was, and the area where it began.

export const NOBODY: Person = { id: '', firstName: '', photo: null, ridesCompleted: 0, ridesAllGood: 0 };

/** Both ends of the ride become this one place: the middle of the area that the offer named. Where it went is gone. */
export const onlyArea = (pickup: Place): Place => ({ id: '', name: '', detail: '', at: areaOf(pickup.at).middle, kind: 'address' });

/** Empty words mean that something was said and is not kept. Null means that nothing was said. */
export const NOT_KEPT = '';

const TENTH_OF_A_MILE = 160.9344;
const roughly = ({ meters, seconds }: { meters: number; seconds: number }) =>
  ({ meters: Math.round(Math.round(meters / TENTH_OF_A_MILE) * TENTH_OF_A_MILE), seconds: Math.round(seconds / 60) * 60 });

/** How far and how long, without the way. Exact while a problem may still be weighed, so that both phones suggest the same amount. */
export const howFar = <T extends { meters: number; seconds: number }>(way: T, closed: boolean): T => ({ ...way, ...(closed ? roughly(way) : {}) });
export const withoutWay = (route: RouteInfo, closed: boolean): RouteInfo => ({ ...howFar(route, closed), points: [] });

/**
 * People may write a name or an address into their words. They are needed while a problem is open. About something left
 * in the car they stay: they say how to give it back.
 */
export const keepsWords = (kind: Problem['kind'] | undefined, closed: boolean): boolean => !closed || kind === 'lost_item';

const OPEN = ['ended', 'agreeing', 'panel'];
/** Nothing about the fare can be weighed any more. */
export const isClosed = (ride: Ride): boolean => !isRiding(ride) && !OPEN.includes(ride.state) && !isHeld(ride);

/** `closed`: as the rules have it by now, if nobody has played the ride that far yet. */
export function forgetRider(entry: Entry, closed = isClosed(entry.ride)): void {
  const { ride } = entry;
  const place = onlyArea(ride.pickup);
  const { problem } = ride;
  const words = problem?.statement.rider;
  entry.ride = {
    ...ride, rider: NOBODY, pickup: place, dropoff: place, needs: NO_NEEDS,
    route: withoutWay(ride.route, closed), quote: { ...howFar(ride.quote, closed), lines: [] },
    problem: problem && words && !keepsWords(problem.kind, closed) ? { ...problem, statement: { ...problem.statement, rider: NOT_KEPT } } : problem,
  };
  entry.approach = { points: [], meters: 0, seconds: 0, source: entry.approach.source };
  entry.number = '';
}

export const isForgotten = ({ side, ride }: Entry): boolean => side === 'driver' && !isRiding(ride);

/**
 * How much time has passed since `from`, by the clock on the wall. While that clock is behind `from`, it was set back, and
 * time counts from the earliest it has shown since. Once it is past `from` again, `from` counts, so a clock that was wrong
 * for a moment adds nothing. Only for erasing: what the rides themselves go by is never changed here.
 */
export function passedSince(from: number, at: { setBack?: SetBack }, wall: number): number {
  if (wall >= from) {
    delete at.setBack;
    return wall - from;
  }
  const to = at.setBack?.from === from ? Math.min(at.setBack.to, wall) : wall;
  at.setBack = { from, to };
  return wall - to;
}

/** For what was saved by earlier versions. An old hold counts as the ride it is for somebody who comes at `now`. */
export function forgetRiders({ entries, desk }: Part, now: number): void {
  const drives = entries.filter((e) => e.side === 'driver').map((entry) => ({ entry, stands: takeOffHold(entry, now).ride }));
  for (const { entry, stands } of drives) if (!isRiding(stands)) forgetRider(entry, isClosed(stands));
  if (drives.length > 0 && !drives.some(({ stands }) => isRiding(stands))) desk.at = parked(desk.at);
}

/** The longest time from the end of a ride until nothing about its fare can be decided any more. */
const LONGEST_OPEN = Math.max(clockMs('payoutAfterEndedByPerson'), clockMs('payoutAfterEndedByTimeout')) + clockMs('disputeDeadline');

/**
 * For somebody who is signed out, or in whose mode the app is not: nobody plays their rides on. Practice time still passes
 * for them, at least as fast as the clock on the wall, and the clocks of ride-rules.json end a ride without anybody. No
 * other phone can move it, so what those clocks say by now is what the person will find; until then the pickup stays.
 * An old hold waits for this person without an end (oldHolds.ts), but the rider's words do not wait longer than any problem
 * lasts. `left`: signed out. Then nobody can answer an open offer any more. Returns whether anything went.
 */
export function forgetAway(part: Part, realNow: number, left: boolean): boolean {
  const { clock, entries, desk } = part;
  const before = JSON.stringify([entries.filter((e) => e.side === 'driver'), desk]);
  const passed = passedSince(clock.realAt, part, realNow) * clock.speed;
  const now = clock.at + passed;
  let going = false;
  for (const entry of entries) {
    if (entry.side !== 'driver') continue;
    const { ride } = takeOffHold(entry, now);
    const played = step(ride, { type: 'tick' }, now);
    const stands = played.ok ? played.ride : ride;
    if (isRiding(stands)) going = true;
    // What the played rider still has to do is done when this person is back, as if in time. Neighbors then need the exact figures.
    else forgetRider(entry, isClosed(entry.tasks.length > 0 ? entry.ride : stands) || (isHeld(entry.ride) && passed >= LONGEST_OPEN));
  }
  if (!going && entries.some((e) => e.side === 'driver')) desk.at = parked(desk.at);
  if (left || (desk.offerEndsAt !== null && now >= desk.offerEndsAt)) dropOffer(desk);
  return JSON.stringify([entries.filter((e) => e.side === 'driver'), desk]) !== before;
}

/** Whether time alone can still make this part forget something. */
export const willForget = ({ entries }: Part): boolean => entries.some((e) => e.side === 'driver' && !isClosed(e.ride));

/** The rider who asked goes with it. */
export function dropOffer(desk: Part['desk']): void {
  desk.offer = null;
  desk.offerEndsAt = null;
}

/** My car waits near where I last drove it. The exact spot is where that rider got out. */
export const parked = (at: LngLat): LngLat => publicSpotNear(at);

// --- Copies of damaged data ---

/** Whoever has one of these is a ride, one end of it, or somebody on it. */
const OF_A_RIDE = ['side', 'ride', 'terms', 'salt', 'rider', 'pickup', 'dropoff', 'approach', 'points', 'statement', 'said', 'file', 'detail', 'firstName'];
const DRIVES_NOW = ['desk', 'offer', 'request'];
const OWN = ['me', 'quotes']; // who the person is, and the prices they asked for themselves

type Loose = Record<string, unknown>;
const isObject = (x: unknown): x is Loose => typeof x === 'object' && x !== null && !Array.isArray(x);

/**
 * A copy of damaged data is kept as text, and nobody can tell from it which rides are over, or even who drove. So only what
 * is clearly the person's own stays whole: rides they took themselves. Of every other ride it keeps what is listed here. If
 * the text cannot be read at all, every word in it goes but a few that name nobody. Notes go in any case: here the person
 * could neither see nor delete them.
 */
export function withoutRiders(text: string): string {
  let all: unknown;
  try {
    all = JSON.parse(text);
  } catch {
    return withoutWords(text);
  }
  const kept = JSON.stringify(ownOf(all, ''));
  return kept === JSON.stringify(all) ? text : kept;
}

function ownOf(value: unknown, key: string): unknown {
  if (DRIVES_NOW.includes(key)) return null;
  if (key === 'notes') return [];
  if (Array.isArray(value)) return value.map((one) => ownOf(one, key));
  if (typeof value === 'string') return key === 'entries' ? null : /^\s*["[{]/.test(value) ? withoutRiders(value) : value; // a ride can have become a text
  if (!isObject(value) || OWN.includes(key) || value.side === 'rider') return value;
  if (OF_A_RIDE.some((field) => field in value)) return listed(value);
  return Object.fromEntries(Object.entries(value).map(([field, one]) => [field, ownOf(one, field)]));
}

const plain = (x: unknown): unknown => (typeof x === 'number' || (typeof x === 'string' && /^[\w+/=-]+$/.test(x)) ? x : undefined);

function listed({ side, id, ride, account, settlement }: Loose): Loose {
  const { id: rideId, settlement: paid } = isObject(ride) ? ride : {} as Loose;
  const money = settlement ?? paid;
  const { how, refundCents, driverCents, at } = isObject(money) ? money : {} as Loose;
  return {
    side: plain(side), id: plain(ride ? rideId : id), account: plain(account),
    ...(money ? { settlement: { how: plain(how), refundCents: plain(refundCents), driverCents: plain(driverCents), at: plain(at) } } : {}),
  };
}

const NAMES_NOBODY = ['by', 'life', 'side', 'state', 'how', 'mode', 'nextTrip', 'rideId', 'account'];
const LINE_KINDS = ['added', 'held', 'returned', 'fare_paid', 'fare_earned'];

function withoutWords(text: string): string {
  let key = '';
  return text
    .replace(/"((?:[^"\\]|\\.?)*)"?(\s*:)?/g, (all, inner: string, isKey?: string) => {
      if (isKey) key = inner;
      return isKey || NAMES_NOBODY.includes(key) || (key === 'kind' && LINE_KINDS.includes(inner)) ? all : '""';
    })
    .replace(/\[\s*-?\d+\.\d+(\s*,\s*(-?\d+(\.\d+)?)?)?\s*\]?/g, '[]')
    .replace(/"notes"\s*:\s*\[(?:[^[\]]|\[\])*\]?/g, '"notes":[]'); // their times too
}
