import type { Bps, Cents, Driver, EpochMs, FareQuote, LngLat, Needs, Place, Ride, Role, RouteInfo } from '@blockassist/core';
import type { Contact, MoneyLine, PracticeTrip } from '../../ports';
import { PRACTICE_HOME } from '../geo/places.data';

/** Something a simulated person will do. Dropped as soon as the ride moves on to another stage. */
export interface Task {
  at: EpochMs;
  do: 'accept' | 'arrive' | 'type_number' | 'leave' | 'end' | 'read_number' | 'give_up' | 'all_good' | 'complain' | 'answer' | 'answer_note' | 'no_draw' | 'seat' | 'vote';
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
  plannedSketch?: { x: number; y: number }[]; // missing in cases saved before it was drawn
  actual: { meters: number; seconds: number };
  mine: 'invited' | 'voted' | 'gone';
}

/** A neighbor's yes to one problem. */
export interface Claim { id: string; round: number; seated: boolean }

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
  accepted: string[]; // those who get the seats of this round, by seat
  claims?: Claim[]; // every yes that still counts for its neighbor. Missing in rides saved before it was kept
  answers: number; // how often the simulated other side has answered
  numberRead: boolean;
  seen?: true; // the driver has left the last page of this ride
  file: CaseFile | null; // reviewer cases only
}

export interface SavedQuote {
  needs: Needs; // what the driver was chosen for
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
  since?: number; // when somebody last chose to start over, by the clock on the wall. Missing: never
  revision: number; // one more with every change
  by: string; // the tab that saved it
  life: string; // new after starting over
}

/** Starting over wins over everything from before it, however many changes that has seen. */
export function isNewer(a: Stamp, b: Stamp): boolean {
  const [x, y] = [a.since ?? 0, b.since ?? 0];
  return x !== y ? x > y : a.revision > b.revision || (a.revision === b.revision && a.by > b.by);
}

/** Everything that belongs to one person, their own practice clock included. */
/** The clock on the wall was behind `from`. `to` is the earliest it has shown since. See forget.ts. */
export interface SetBack { from: number; to: number }

export interface Part {
  clock: { at: number; realAt: number; speed: 1 | 10 | 60 };
  serial: number;
  nextTrip: PracticeTrip;
  me: Profile | null;
  quotes: SavedQuote[];
  entries: Entry[]; // oldest first
  desk: { online: boolean; at: LngLat; offer: Entry | null; offerEndsAt: EpochMs | null; offerAt: EpochMs | null; missed: number };
  cases: { nextAt: EpochMs | null; told: string[]; creditCents: Cents };
  resolved: Resolved[];
  money: MoneyLine[]; // oldest first, never shortened: the balance is their sum
  setBack?: SetBack;
}

/** Somebody who has signed in on this phone. The full number or address is never kept. */
export interface SavedAccount {
  id: string;
  contact: string; // shortened, for screens
  known: string; // to know the same contact again
  address: string; // of the wallet
  newKey?: true; // it is another one than before, and the person has not read that yet
  part: Part | null; // null while signed in: then it is in the world itself. Otherwise null only if it was damaged
}

/** A code that was asked for. The only place with the full contact, and only as long as the code can be used. */
export interface OpenCode { contact: Contact; code: string; sentAt: EpochMs; triesLeft: number }

/** When somebody last asked for a code, by the fingerprint of the contact. */
export interface Wait { known: string; sentAt: EpochMs }

/** The person signed in now, and what is kept for the others. Signed out, the part is an empty one. */
export interface World extends Part {
  version: 1;
  stamp: Stamp;
  accounts: SavedAccount[];
  signedIn: string | null;
  last?: string; // the account that was signed in before the one now, or before nobody
  code: OpenCode | null;
  waits?: Wait[];
  unclaimed: Part | null; // from before there were accounts, for the first one that signs in
}

export const NO_NEEDS: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };

export const freshProfile = (id: string): Profile => ({
  id, firstName: '', savedPlaces: [PRACTICE_HOME], people: [], needs: NO_NEEDS, onboarded: false, mode: 'rider',
});

export const freshPart = (realNow: number): Part => ({
  clock: { at: realNow, realAt: realNow, speed: 1 },
  serial: 0,
  nextTrip: 'smooth',
  me: null,
  quotes: [],
  entries: [],
  desk: { online: false, at: PRACTICE_HOME.at, offer: null, offerEndsAt: null, offerAt: null, missed: 0 },
  cases: { nextAt: null, told: [], creditCents: 0 },
  resolved: [],
  money: [],
});

export const freshWorld = (realNow: number, stamp: Stamp): World => ({
  version: 1, stamp, accounts: [], signedIn: null, code: null, unclaimed: null, ...freshPart(realNow),
});

/** Somebody is in the car. After a safety report the trip goes on, although the fare is already on hold. */
export const onTrip = (ride: Ride): boolean => ride.state === 'in_trip' || (ride.held?.from === 'in_trip' && ride.endedAt === null);

/** Changes whenever the ride moves on, including inside a panel. A safety report does not move a trip on: the car keeps driving. */
export function stageOf(ride: Ride): string {
  if (onTrip(ride)) return 'in_trip';
  const panel = ride.problem?.panel;
  return ride.state === 'panel' && panel ? `panel:${panel.round}:${panel.phase}` : ride.state;
}

/** From the search until the drop-off. */
export const isRiding = (ride: Ride): boolean => ['searching', 'on_the_way', 'arrived'].includes(ride.state) || onTrip(ride);

/** Whoever holds the phone. Empty before there is an account. */
export const myId = (world: World): string => world.me?.id ?? '';

export const activeEntry = (world: World, side: Role): Entry | undefined =>
  world.entries.find((e) => e.side === side && isRiding(e.ride));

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
