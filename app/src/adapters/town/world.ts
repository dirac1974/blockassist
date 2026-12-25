import type { Cents, Driver, EpochMs, FareQuote, LngLat, Needs, Person, Place, ProblemKind, Role, RouteInfo } from '@blockassist/core';
import type { Base64, CaseFile, Drive, Key, NoDraw, Tell, Terms, Town, TownDriver, Words } from '../../../../town/protocol';
import type { PracticeTrip } from '../../ports';
import { PRACTICE_HOME } from '../geo/places.data';
import type { Noted } from '../sim/notes';
import type { OpenCode, Profile, SetBack, Stamp, Wait } from '../sim/world';
import type { RideCall } from './chain/rides';

/** Something the person has decided and the chain has perhaps not heard of yet. Saved before it is sent. */
export interface Intent {
  call: SavedCall;
  stateBefore: string; // the ride's state when it was decided. In another one the decision no longer holds
  message: Base64 | null; // as signed; null if a new signature is needed
  signature: Base64 | null;
  decidedAt: EpochMs; // by the person. Both times are on the clock on the wall
  sentAt: EpochMs; // the last time something new was signed for it; until then the time of the decision
  refused?: true; // so says the town. It is not sent again, but only the chain can tell that it has not happened
}
/** `RideCall` without the bytes that are worked out again from the terms, and the booking. */
export type SavedCall =
  | { call: 'book_ride' } | { call: 'accept_ride' }
  | Exclude<RideCall, { call: 'accept_ride' }>;

/** What one side said about a problem, in the town only. */
export interface Said { by: Role; at: EpochMs; words: Words | null }

/** What the chain announced about a ride, read from `history`. */
export interface Announced {
  disputed: { by: Role; askedCents: Cents; at: EpochMs } | null;
  offers: { by: Role; refundCents: Cents; at: EpochMs }[];
  settled: { how: 'cancel' | 'rider' | 'clock' | 'agreement' | 'panel' | 'fallback' | 'concession'; by: Role | null; riderCents: Cents; driverCents: Cents; at: EpochMs } | null;
}

/** What is known of the neighbors of one ride. A panel is kept only after this app has repeated its draw. */
export interface Drawn {
  panels: Base64[]; // the panel accounts, by round
  numbers: Partial<Record<0 | 1, Base64>>; // drand's, as told, to repeat the draws with
  noDraw: NoDraw | null; // final: nobody, or nobody else, can be drawn
}

/** One ride this person is on. All times are chain time. */
export interface Entry extends Drawn {
  id: Key; // the address of the ride
  rideId: Base64;
  side: Role;
  terms: Terms;
  salt: Base64;
  route: RouteInfo;
  approach: RouteInfo;
  quote: FareQuote;
  rider: Person;
  driver: TownDriver;
  number: string | null; // the rider's four digits, on the rider's phone only
  account: Base64 | null; // the last genuine bytes of the ride; null until it is booked
  heldCents: Cents; // in the ride's own account
  announced: Announced;
  drive: Drive | null;
  heard: string | null; // the driver's phone: the digits the rider read out. The rider's: those the driver typed
  heardN: number; // the item they came with
  answeredN: number; // the rider's phone: the item it has already answered
  checked: { n: number; right: boolean } | null; // the driver's phone: what became of the digits typed last
  wrongDigits: number;
  report: { kind: ProblemKind; by: Role; askedCents: Cents | null; at: EpochMs } | null;
  said: Said[];
  stoppedAt: number | null; // meters from the drop-off
  intent: Intent | null;
  ended?: number; // when the last decision was made that is over, done or given up. A tab that still has it lets go of it
  /** Its booking has left this phone. From then on it is never forgotten, whatever the town says: it may still arrive. */
  sent?: true;
  tells: { id: string; tell: Tell }[]; // to be told before the intent is sent, and again until the town has heard it
  seen: boolean;
  /** The driver's phone: when it last knew that the ride stands as `account` says, by the clock on the wall. */
  readAt?: EpochMs;
  setBack?: SetBack;
  saidYes?: true; // the driver's yes was signed. It may have arrived, whatever the town says
  heardAt?: EpochMs; // a request: when this phone first had it, by the clock on the wall
  /** The driver's phone, after the ride: rider, places, way, needs and salt are erased; see forget.ts. */
  forgotten?: true;
}

/** What the person has answered to a case. The first one saved counts; see ballots.ts. */
export interface Ballot { vote: number; salt: Base64 }

/** A ride of two other people whose neighbors this person is one of, or was asked to be. */
export interface Case extends Drawn {
  id: Key; // the address of the ride
  round: 0 | 1; // the one the person was drawn in
  file: CaseFile | null; // null while only the draw has been told
  account: Base64 | null; // the last genuine bytes of the ride
  announced: Announced;
  ballot: Ballot | null; // a copy for the screens
  left: boolean; // stepped aside: nothing was sent, and it is not shown again
  /** Read as over, and that after the time for opening votes had ended. Before that a vote is still kept, and the end is looked at again. */
  closed?: true;
  tooEarly?: true; // the town asked for this vote before its time. It gets nothing more
}

export interface SavedQuote {
  quote: FareQuote;
  route: RouteInfo;
  pickup: Place;
  dropoff: Place;
  needs: Needs;
  driver: Key | null;
  person: TownDriver | null;
  approach: RouteInfo | null;
  pickupMinutes: number;
}

/** Everything that belongs to one person. */
export interface Part extends Noted {
  me: Profile | null;
  town: Pick<Town, 'number' | 'genesis' | 'mint' | 'payer' | 'screenOffset' | 'neighborsCanDecide'> | null;
  /** The person wants to begin again in a new town. Nothing is forgotten before another town has really answered. */
  leaving: boolean;
  time: number; // the last chain time that was shown, in milliseconds
  after: number; // the last news that was taken in
  entries: Entry[];
  request: Entry | null; // somebody asks this person to drive
  quotes: SavedQuote[];
  desk: { online: boolean; at: LngLat };
  freeCents: Cents; // as last read from the chain
  added: { at: EpochMs; cents: Cents }[]; // money that came from the town
  nextTrip: PracticeTrip;
  cases: Case[]; // oldest first
  creditCents: Cents; // practice thanks for answering
  givenUp: Key[]; // bookings that were dropped before anything of them had left this phone, so that no other tab brings one back
}

export interface SavedAccount { id: string; contact: string; known: string; address: Key; newKey?: true; part: Part | null }

export interface World extends Part {
  version: 1;
  stamp: Stamp;
  accounts: SavedAccount[];
  signedIn: string | null;
  last?: string; // the account that was signed in before the one now, or before nobody
  code: OpenCode | null;
  waits?: Wait[];
}

export const QUOTES_KEPT = 4;

export const NOTHING_ANNOUNCED: Announced = { disputed: null, offers: [], settled: null };

export const NOTHING_DRAWN = (): Drawn => ({ panels: [], numbers: {}, noDraw: null });

export const freshPart = (): Part => ({
  me: null, town: null, leaving: false, time: 0, after: 0, entries: [], request: null, quotes: [], desk: { online: false, at: PRACTICE_HOME.at }, freeCents: 0, added: [], nextTrip: 'smooth', cases: [], creditCents: 0, givenUp: [], notes: [], notesGone: [],
});
export const freshWorld = (stamp: Stamp): World => ({ version: 1, stamp, accounts: [], signedIn: null, code: null, ...freshPart() });

const PART_KEYS = Object.keys(freshPart()) as (keyof Part)[];
export const takeOut = (world: World): Part => Object.fromEntries(PART_KEYS.map((k) => [k, world[k]])) as unknown as Part;

export function putAway(world: World): void {
  const account = world.accounts.find((a) => a.id === world.signedIn);
  if (account) {
    world.desk.online = false;
    world.request = null; // the rider who asked goes with it
    account.part = takeOut(world);
    world.last = account.id;
  }
  Object.assign(world, freshPart(), { signedIn: null, code: null });
}

/** Without the rides and the money, which belong to one key in one town. Who the person is and what they noted stay. */
export const startAnew = (world: World): void => { Object.assign(world, freshPart(), { me: world.me, notes: world.notes, notesGone: world.notesGone }); };

/** The key was damaged or gone, and this is a new one. The rides and dollars of the old one are out of reach; the person is the same. */
export function otherKey(world: World, address: Key): void {
  const account = world.accounts.find((a) => a.id === world.signedIn)!;
  Object.assign(account, { address, newKey: true });
  startAnew(world);
}

export function bringBack(world: World, account: Omit<SavedAccount, 'part' | 'newKey'>): { isNew: boolean } {
  putAway(world);
  const before = world.accounts.find((a) => a.id === account.id);
  const part = before?.part ?? null;
  world.accounts = [...world.accounts.filter((a) => a.id !== account.id), { ...account, ...(before?.newKey ? { newKey: true as const } : {}), part: null }];
  Object.assign(world, part ?? freshPart(), { signedIn: account.id });
  if (before && before.address !== account.address) otherKey(world, account.address);
  return { isNew: part === null };
}

/** Nothing of it has left this phone, as far as this copy knows. */
const isUnsent = (entry: Entry): boolean => entry.account === null && !entry.sent;

export function giveUp(part: Part, id: Key): void {
  if (!part.entries.some((e) => e.id === id && isUnsent(e))) return;
  part.entries = part.entries.filter((e) => e.id !== id);
  part.givenUp = [...part.givenUp, id];
}

/**
 * Two tabs know the same people. The newer state wins, but no ride, no case and no decision under way that only the other
 * one knows of may get lost, also if one of them has just signed out. That is only so for the same key in the same town:
 * what belonged to a town that is gone stays gone. Returns `newer` itself if there was nothing to add. What was added is
 * never taken out again without a trace that stops it from being added once more, so two tabs come to an end.
 */
export function merged(newer: World, older: World): World {
  if (newer.stamp.life !== older.stamp.life) return newer;
  const of = (world: World, id: string) => { const account = world.accounts.find((a) => a.id === id); return account && { address: account.address, part: world.signedIn === id ? world : account.part }; };
  let world = newer;
  for (const { id } of newer.accounts) {
    const [mine, theirs] = [of(newer, id)!, of(older, id)];
    if (!mine.part || !theirs?.part || mine.address !== theirs.address) continue;
    const more = whatIsMissing(mine.part, theirs.part);
    if (!more) continue;
    if (id === newer.signedIn) world = { ...world, ...more };
    else world = { ...world, accounts: world.accounts.map((a) => (a.id === id ? { ...a, part: { ...a.part!, ...more } } : a)) };
  }
  return world;
}

function whatIsMissing(newer: Part, older: Part): Pick<Part, 'town' | 'entries' | 'cases' | 'givenUp'> | null {
  if (newer.town && older.town && newer.town.number !== older.town.number) return null;
  const missing = <T extends { id: string }>(from: T[], into: T[]): T[] => from.filter((x) => !into.some((n) => n.id === x.id));
  const gone = older.givenUp.filter((id) => !newer.givenUp.includes(id));
  const entries = missing(older.entries, newer.entries).filter((e) => !(isUnsent(e) && newer.givenUp.includes(e.id)));
  const cases = missing(older.cases, newer.cases).filter((c) => c.ballot !== null && !c.closed); // the closed ones are taken out when there are many
  const left = newer.entries.filter((e) => !(isUnsent(e) && gone.includes(e.id)));
  const known = left.map((entry) => withDecision(entry, older.entries.find((e) => e.id === entry.id)));
  const theirs = newer.cases.map((c) => (!c.tooEarly && older.cases.some((o) => o.id === c.id && o.tooEarly) ? { ...c, tooEarly: true as const } : c));
  if (entries.length + cases.length + gone.length === 0 && known.every((e, i) => e === newer.entries[i]) && theirs.every((c, i) => c === newer.cases[i])) return null;
  return { town: newer.town ?? older.town, entries: [...known, ...entries], cases: [...theirs, ...cases], givenUp: [...newer.givenUp, ...gone] };
}

/**
 * A tab that has read a ride just before something was decided, sent or found out knows the ride without it, and may still
 * save more often. That something was sent is never forgotten, and a decision that is over does not begin again.
 */
function withDecision(entry: Entry, older: Entry | undefined): Entry {
  if (!older) return entry;
  const more: Partial<Entry> = {};
  const [ended, its] = [entry, older].map((e) => e.ended ?? -Infinity) as [number, number];
  if (its > ended) more.ended = its;
  let intent = entry.intent && its > ended && entry.intent.decidedAt <= its ? null : entry.intent;
  if (!intent && older.intent && older.intent.decidedAt > Math.max(ended, its)) {
    intent = older.intent;
    more.tells = older.tells;
  }
  if (intent !== entry.intent) more.intent = intent;
  if (older.sent && !entry.sent) more.sent = true;
  if (older.saidYes && !entry.saidYes) more.saidYes = true;
  if (entry.account === null && older.account !== null) Object.assign(more, { account: older.account, heldCents: older.heldCents, announced: older.announced });
  return Object.keys(more).length > 0 ? { ...entry, ...more } : entry;
}

export const driverIn = (lang: 'en' | 'es', driver: TownDriver): Driver => ({ ...driver, car: { ...driver.car, colorName: driver.car.colorName[lang] } });
