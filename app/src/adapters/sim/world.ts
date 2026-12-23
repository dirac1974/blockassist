import { RULES } from '@blockassist/core';
import type { Bps, Cents, Driver, EpochMs, FareQuote, LngLat, Needs, Place, Ride, Role, RouteInfo } from '@blockassist/core';
import type { PracticeTrip } from '../../ports';
import { PRACTICE_HOME } from '../geo/places.data';

/** Something a simulated person will do. Dropped as soon as the ride moves on to another stage. */
export interface Task {
  at: EpochMs;
  do: 'accept' | 'arrive' | 'type_number' | 'leave' | 'end' | 'read_number' | 'give_up' | 'all_good' | 'complain' | 'answer' | 'answer_note' | 'seat' | 'vote';
  neighbor?: string;
}

/** One drive, to the pickup or to the drop-off. All times are practice time. */
export interface Leg {
  startAt: EpochMs;
  driveMs: number; // the whole way, without the hold
  holdShare: number; // where on the way the car stands still
  holdMs: number;
  stopShare: number; // 1 = all the way
  done: boolean;
}

export interface CaseFile {
  story: string; // id in cases.data.ts
  sketch: { x: number; y: number }[];
  actual: { meters: number; seconds: number };
  mine: 'invited' | 'voted' | 'gone';
}

export interface Entry {
  side: Role | 'reviewer'; // which side the person holding the phone is on
  ride: Ride;
  number: string; // the rider's 4 digits
  trip: PracticeTrip;
  driver: Driver | null; // the simulated driver who will accept
  approach: RouteInfo;
  pickupMinutes: number;
  leg: Leg | null;
  tasks: Task[];
  invited: string[]; // every neighbor asked so far
  accepted: string[]; // those who said yes in this round, in draw order
  answers: number; // how often the simulated other side has answered
  numberRead: boolean;
  seen?: true; // the driver has left the last page of this ride
  file: CaseFile | null; // reviewer cases only
}

export interface SavedQuote {
  quote: FareQuote;
  route: RouteInfo;
  pickup: Place;
  dropoff: Place;
  driver: Driver | null;
  approach: RouteInfo;
  pickupMinutes: number;
}

export interface Profile {
  id: string; // new for every account, so nothing kept from an earlier one can be taken for this one's
  firstName: string;
  savedPlaces: Place[];
  people: { name: string; phone: string }[];
  needs: Needs;
  onboarded: boolean;
  mode: Role;
}

export interface Resolved { how: 'agreed' | 'conceded' | 'panel' | 'fallback'; hours: number; bps: Bps }

/** Tells two open tabs which saved state is the newer one. */
export interface Stamp {
  revision: number; // one more with every change
  by: string; // the tab that saved it
  life: string; // new after starting over
}

export const isNewer = (a: Stamp, b: Stamp): boolean => a.revision > b.revision || (a.revision === b.revision && a.by > b.by);

export interface World {
  version: 1;
  stamp: Stamp;
  clock: { at: number; realAt: number; speed: 1 | 10 | 60 };
  serial: number;
  nextTrip: PracticeTrip;
  me: Profile | null;
  quotes: SavedQuote[];
  entries: Entry[]; // oldest first
  desk: { online: boolean; at: LngLat; offer: Entry | null; offerEndsAt: EpochMs | null; offerAt: EpochMs | null; missed: number };
  cases: { nextAt: EpochMs | null; told: string[]; creditCents: Cents };
  seatLog: Record<string, EpochMs[]>; // when each neighbor last took a seat
  resolved: Resolved[];
}

export const NO_NEEDS: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };

export const freshProfile = (id: string): Profile => ({
  id, firstName: '', savedPlaces: [PRACTICE_HOME], people: [], needs: NO_NEEDS, onboarded: false, mode: 'rider',
});

export const freshWorld = (realNow: number, stamp: Stamp): World => ({
  version: 1,
  stamp,
  clock: { at: realNow, realAt: realNow, speed: 1 },
  serial: 0,
  nextTrip: 'smooth',
  me: null,
  quotes: [],
  entries: [],
  desk: { online: false, at: PRACTICE_HOME.at, offer: null, offerEndsAt: null, offerAt: null, missed: 0 },
  cases: { nextAt: null, told: [], creditCents: 0 },
  seatLog: {},
  resolved: [],
});

/** Changes whenever the ride moves on, including inside a panel. */
export function stageOf(ride: Ride): string {
  const panel = ride.problem?.panel;
  return ride.state === 'panel' && panel ? `panel:${panel.round}:${panel.phase}` : ride.state;
}

export const RIDING = ['searching', 'on_the_way', 'arrived', 'in_trip'];

/** Whoever holds the phone. Empty before there is an account. */
export const myId = (world: World): string => world.me?.id ?? '';

export const activeEntry = (world: World, side: Role): Entry | undefined =>
  world.entries.find((e) => e.side === side && RIDING.includes(e.ride.state));

const FULL_ROUTES = 30;

/** Old rides keep their facts but not the line on the map, so the saved file stays small. */
export function trim(world: World): void {
  const over = world.entries.filter((e) => e.ride.stateDeadlineAt === null);
  for (const entry of over) if (entry.approach.points.length > 2) entry.approach = thin(entry.approach);
  for (const entry of over.slice(0, -FULL_ROUTES)) {
    if (entry.ride.route.points.length > 2) entry.ride = { ...entry.ride, route: thin(entry.ride.route) };
  }
}

const thin = (route: RouteInfo): RouteInfo => ({ ...route, points: [route.points[0]!, route.points.at(-1)!] });

/** Null for anything that is not a complete saved world of this version. */
export function readWorld(text: string | null): World | null {
  if (!text) return null;
  try {
    const world: unknown = JSON.parse(text);
    if (!isWorld(world)) return null;
    if (world.me) world.me.id ??= 'me'; // accounts from before ids were given: their rides say 'me'
    return world;
  } catch {
    return null;
  }
}

type Loose = Record<string, unknown>;
const isObject = (x: unknown): x is Loose => typeof x === 'object' && x !== null && !Array.isArray(x);
const isTime = (x: unknown): x is number => typeof x === 'number' && x >= 0 && x < 8e15;
const isTimeOrNull = (x: unknown): boolean => x === null || isTime(x);
const isList = (x: unknown, each: (item: unknown) => boolean): boolean => Array.isArray(x) && x.every(each);
const isText = (x: unknown): x is string => typeof x === 'string';
const isSpot = (x: unknown): boolean => Array.isArray(x) && x.length === 2 && x.every((n) => Number.isFinite(n));
const isPlace = (x: unknown): boolean => isObject(x) && isText(x.id) && isText(x.name) && isText(x.detail) && isSpot(x.at);
const isRoute = (x: unknown): boolean => isObject(x) && isList(x.points, isSpot) && isTime(x.meters) && isTime(x.seconds);
const isQuote = (x: unknown): boolean => isObject(x) && isText(x.id) && isTime(x.totalCents) && Array.isArray(x.lines);

function isRide(x: unknown): boolean {
  return isObject(x) && isText(x.id) && RULES.states.includes(x.state as string)
    && isPlace(x.pickup) && isPlace(x.dropoff) && isRoute(x.route) && isQuote(x.quote)
    && isObject(x.needs) && isObject(x.rider) && (x.driver === null || isObject(x.driver))
    && isTime(x.bookedAt) && isTimeOrNull(x.stateDeadlineAt)
    && (x.problem === null || (isObject(x.problem) && Array.isArray(x.problem.offers)))
    && (x.settlement === null || (isObject(x.settlement) && isTime(x.settlement.refundCents) && isTime(x.settlement.driverCents)));
}

function isEntry(x: unknown): boolean {
  return isObject(x) && ['rider', 'driver', 'reviewer'].includes(x.side as string) && isRide(x.ride) && isText(x.number)
    && isRoute(x.approach) && isTime(x.pickupMinutes) && (x.leg === null || (isObject(x.leg) && isTime(x.leg.startAt) && isTime(x.leg.driveMs)))
    && isList(x.tasks, (t) => isObject(t) && isTime(t.at) && isText(t.do)) && isList(x.invited, isText) && isList(x.accepted, isText)
    && (x.side === 'reviewer') === isObject(x.file);
}

function isProfile(x: unknown): boolean {
  return isObject(x) && isText(x.firstName) && isList(x.savedPlaces, isPlace) && isObject(x.needs)
    && isList(x.people, (p) => isObject(p) && isText(p.name) && isText(p.phone)) && (x.mode === 'rider' || x.mode === 'driver');
}

function isWorld(x: unknown): x is World {
  if (!isObject(x) || x.version !== 1 || !isObject(x.stamp) || !isObject(x.clock) || !isObject(x.desk) || !isObject(x.cases) || !isObject(x.seatLog)) return false;
  return isTime(x.stamp.revision) && isText(x.stamp.by) && isText(x.stamp.life) && isTime(x.clock.at) && isTime(x.clock.realAt) && [1, 10, 60].includes(x.clock.speed as number) && isTime(x.serial)
    && ['smooth', 'short', 'late', 'no_driver'].includes(x.nextTrip as string)
    && (x.me === null || isProfile(x.me)) && isList(x.entries, isEntry)
    && isList(x.quotes, (q) => isObject(q) && isQuote(q.quote) && isRoute(q.route) && isRoute(q.approach) && isPlace(q.pickup) && isPlace(q.dropoff))
    && isSpot(x.desk.at) && (x.desk.offer === null || isEntry(x.desk.offer)) && isTimeOrNull(x.desk.offerEndsAt) && isTimeOrNull(x.desk.offerAt)
    && isTimeOrNull(x.cases.nextAt) && isList(x.cases.told, isText) && isTime(x.cases.creditCents)
    && Object.values(x.seatLog).every((times) => isList(times, isTime))
    && isList(x.resolved, (r) => isObject(r) && isText(r.how) && Number.isFinite(r.hours) && Number.isFinite(r.bps));
}
