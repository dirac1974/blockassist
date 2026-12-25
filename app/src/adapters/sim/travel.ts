import type { LngLat } from '@blockassist/core';
import { distanceMeters, positionAlong } from '../geo/geometry';
import type { Chance } from './chance';
import { type Entry, type Leg } from './world';

// How practice drives are shortened: the clock itself runs faster while a car is moving. A drive of 7 minutes takes 7
// minutes of practice time and about 32 seconds of real time. So the minutes shown, the promise, the receipt and the
// lateness rule all agree with each other, because they all read the same clock. Afterwards it runs normally again,
// a little ahead of the clock on the wall.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const SHORT_BY = 700; // meters

export const legEnd = (leg: Leg): number => leg.startAt + Math.ceil(leg.driveMs * leg.stopShare) + leg.holdMs;

export function pickupLeg(entry: Entry, now: number, chance: Chance): Leg {
  const late = entry.trip === 'late';
  return {
    startAt: now, driveMs: driveMs(entry.approach.seconds), stopShare: 1, done: false,
    holdShare: 0.6, holdMs: late ? chance.between(20, 28) * MINUTE : 0,
  };
}

export function tripLeg(entry: Entry, now: number): Leg {
  const { route, dropoff } = entry.ride;
  return {
    startAt: now, driveMs: driveMs(route.seconds), holdShare: 0, holdMs: 0, done: false,
    stopShare: entry.trip === 'short' ? shareBefore(route.points, dropoff.at) : 1,
  };
}

const driveMs = (seconds: number): number => Math.max(30, Math.round(seconds)) * SECOND;

function shareBefore(points: readonly LngLat[], end: LngLat): number {
  for (let share = 0.99; share > 0.3; share -= 0.01) {
    if (distanceMeters(positionAlong(points, share)?.at ?? end, end) >= SHORT_BY) return share;
  }
  return 0.5; // the whole ride is barely longer than that
}

function shareAt(leg: Leg, now: number): number {
  const gone = Math.max(0, now - leg.startAt);
  const untilHold = leg.driveMs * leg.holdShare;
  const driven = gone <= untilHold ? gone : Math.max(untilHold, gone - leg.holdMs);
  return Math.min(leg.stopShare, driven / leg.driveMs);
}

type Driven = Pick<Entry, 'ride' | 'approach' | 'leg'>;
export interface Position { at: LngLat; bearing: number; etaSeconds: number }

export function positionOf(entry: Driven, now: number): Position | null {
  const { state, pickup, route, dropoff } = entry.ride;
  if (state === 'arrived') return { at: pickup.at, bearing: positionAlong(entry.approach.points, 1)?.bearing ?? 0, etaSeconds: 0 };
  if (!entry.leg || (state !== 'on_the_way' && state !== 'in_trip')) return null;
  const [points, end] = state === 'on_the_way' ? [entry.approach.points, pickup.at] : [route.points, dropoff.at];
  const share = shareAt(entry.leg, now);
  const spot = positionAlong(points, share) ?? { at: end, bearing: 0 };
  return { ...spot, etaSeconds: Math.ceil((entry.leg.driveMs * (1 - share)) / SECOND) };
}

/** How far the car is from the drop-off. A car that drove all the way stops at the curb, not on the exact point. */
export function metersLeft(entry: Driven, now: number, chance: Pick<Chance, 'between'>): number | null {
  const position = positionOf(entry, now);
  if (!position) return null;
  return position.etaSeconds === 0 ? chance.between(4, 25) : Math.round(distanceMeters(position.at, entry.ride.dropoff.at));
}

const PICKUP_DEMO = [25, 40, 15] as const; // seconds for the shortest drive, for the longest, and the minutes that count as long
const TRIP_DEMO = [45, 60, 30] as const;
const EMPTY_SEARCH_DEMO = 20 * SECOND;

/** How much faster than normal the practice clock runs because of this ride. */
export function hurry(entry: Entry): number {
  const { state, bookedAt, stateDeadlineAt } = entry.ride;
  // A search that finds nobody would otherwise be five minutes of looking at a screen.
  if (state === 'searching' && !entry.driver && entry.side === 'rider') return (stateDeadlineAt! - bookedAt) / EMPTY_SEARCH_DEMO;
  if (!entry.leg || entry.leg.done) return 1;
  const [shortest, longest, long] = state === 'on_the_way' ? PICKUP_DEMO : TRIP_DEMO;
  const lasts = legEnd(entry.leg) - entry.leg.startAt;
  const demo = (shortest + (longest - shortest) * Math.min(1, lasts / (long * MINUTE))) * SECOND;
  return Math.max(1, lasts / demo);
}
