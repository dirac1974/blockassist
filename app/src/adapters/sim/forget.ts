import type { LngLat, Person, Place, Problem, Ride, RouteInfo } from '@blockassist/core';
import { areaOf, publicSpotNear } from '../geo/areas';
import { NO_NEEDS, isRiding, type Entry, type Part } from './world';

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
/** Nothing about the fare can be weighed any more, or not by anybody in the app. */
export const isClosed = (ride: Ride): boolean => !isRiding(ride) && !OPEN.includes(ride.state);

export function forgetRider(entry: Entry): void {
  const { ride } = entry;
  const closed = isClosed(ride);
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

/** For what was saved by earlier versions. */
export function forgetRiders({ entries, desk }: Part): void {
  for (const entry of entries) if (isForgotten(entry)) forgetRider(entry);
  if (entries.some((e) => e.side === 'driver') && !entries.some((e) => e.side === 'driver' && isRiding(e.ride))) desk.at = parked(desk.at);
}

/** My car waits near where I last drove it. The exact spot is where that rider got out. */
export const parked = (at: LngLat): LngLat => publicSpotNear(at);

const DRIVEN = '"side":"driver"';

/**
 * A copy of damaged data is kept as text, and nobody can tell from it which rides are over. Of rides that this person
 * drove it keeps only what was paid. If it cannot be read at all, every name, place and message in it goes.
 */
export function withoutRiders(text: string): string {
  if (!text.includes(DRIVEN)) return text;
  try {
    return JSON.stringify(JSON.parse(text, (key, value: unknown) => {
      if (key === 'desk' || key === 'offer' || key === 'request') return null;
      const { side, id, ride, account } = (value ?? {}) as { side?: unknown; id?: unknown; ride?: Partial<Entry['ride']>; account?: unknown };
      return side === 'driver' ? { side, id: id ?? ride?.id, account, settlement: ride?.settlement } : value;
    }));
  } catch {
    return text
      .replace(/"(id|firstName|name|detail|salt|rider|driver|en|es)":"(?:[^"\\]|\\.?)*"?/g, '"$1":""')
      .replace(/\[-?\d+\.\d+(,(-?\d+(\.\d+)?)?)?\]?/g, '[]');
  }
}
