// What the app and the town on this computer say to each other. Shared by both sides: change it only together.
// Types only, so that no town code can get into the app. Recorded answers are in examples/.
//
//   POST /town   { "call": "accounts", "ask": { … } }   ->   { "ok": … }  or  { "error": { "code": … } }
//
// The town says only what the chain does not know. A ride's state, its times, the fare, the offers and what is due come
// from the account bytes, which the app decodes itself; how a ride was settled comes from the events in `history`.
import type { Car, LngLat, Needs, Person, Place, ProblemKind, RouteInfo } from '../core/src/types';

export type Key = string; // an address, base58
export type Base64 = string;
export type ChainMs = number; // chain time in milliseconds; the programs see whole seconds. Screens show it plus `Town.screenOffset`
export type Words = { en: string; es: string };

export interface Hello { protocol: 1; rides: Key; jury: Key }

/** One town for each person. It lives as long as the service runs; after that its number is unknown ('no_town'). */
export interface Town {
  number: number;
  genesis: Key; // base58(sha256("blockassist town v1/" + number)). The app works it out itself and accepts nothing else
  mint: Key; // the test dollars, 6 decimals
  payer: Key; // pays fees and rent, and does nothing else in a message the app has built
  screenOffset: number; // fixed for the life of the town, whole days in milliseconds
  neighborsCanDecide: boolean; // enough people are on the lists for a draw
  clock: Clock;
}

/** The time at the moment of answering. It goes on by itself, `rate` times as fast as real time, but not past `until`. */
export interface Clock { now: ChainMs; rate: number; until: ChainMs | null; speed: 1 | 10 | 60 }

export interface Account { owner: Key; data: Base64 }

/** Somebody the town plays. `person.id` is the same as the key. */
export type TownDriver = Person & { car: Omit<Car, 'colorName'> & { colorName: Words } };

export interface DriverFound { driver: Key; person: TownDriver; approach: RouteInfo; pickupMinutes: number }

/** Everything both phones agree on. `termsHash` in the ride account is made from the salt and these; see terms.ts of the app. */
export interface Terms {
  fareCents: number;
  driver: Key;
  rider: Key;
  pickup: Place;
  dropoff: Place;
  meters: number;
  seconds: number;
  needs: Needs;
  pickupMinutes: number;
}
export interface Trip { ride: Key; terms: Terms; salt: Base64; route: RouteInfo; approach: RouteInfo }

/** A ride somebody asks this person to drive. It is already booked on-chain, for them, and lapses by the program's clock. */
export interface Request extends Trip { rideId: Base64; rider: Person }

/** One drive, to the pickup or the drop-off. The same as the simulator's Leg, so both sides work out the same position. */
export interface Drive { startAt: ChainMs; driveMs: number; holdShare: number; holdMs: number; stopShare: number }

/** From this phone to the other person's. Nothing of it is on-chain. */
export type Tell =
  | { what: 'trip'; trip: Trip } // before `book_ride` is sent: without it no driver says yes
  | { what: 'digits'; digits: string } // the rider reads them out, or the driver has typed them
  | { what: 'wrong_digits' } // the rider's phone compared what the driver typed. If they are right it signs `start_trip` instead
  | { what: 'problem'; kind: ProblemKind; askedCents: number | null; words: string | null } // before `open_dispute`; with null it is only a note
  | { what: 'words'; text: string }
  | { what: 'stopped'; metersFromDropoff: number | null } // before `end_trip`
  | { what: 'unsafe' }; // from now on the town sends nothing for this ride

/** From the other person's phone, or about them. */
export type Told =
  | { what: 'request'; request: Request }
  | { what: 'request_gone' }
  | { what: 'forgotten' } // was a request. Once it is answered or over, what it said is not told again
  | { what: 'drives'; to: 'pickup' | 'dropoff'; drive: Drive }
  | { what: 'digits'; digits: string } // the rider reads them out to you, or the driver has typed them
  | { what: 'digits_checked'; right: boolean; triesLeft: number } // of what you typed as the driver
  | { what: 'problem'; kind: ProblemKind; askedCents: number | null; words: Words | null }
  | { what: 'words'; words: Words }
  | { what: 'stopped'; metersFromDropoff: number | null }
  // Neighbors. Who is invited, who said yes, seats, votes and every deadline are in the panel's account.
  /**
   * drand's 64 bytes, to repeat the draw with, for every ride the person takes part in, also as one of the ten. The
   * beacon's number and the lists used are in the panel, the lists themselves in their Pool account.
   */
  | { what: 'drawn'; round: 0 | 1; signature: Base64 }
  | { what: 'no_draw'; why: NoDraw } // final for this ride: the 7-day rule decides
  | { what: 'invited'; round: 0 | 1; file: CaseFile }; // the person is among the ten asked about somebody else's ride

/** offline: drand did not answer. not_published: the town's clock is ahead of the real one. too_late: the 7 days leave no time. */
export type NoDraw = 'offline' | 'not_published' | 'too_late';

export interface Way { miles: number; minutes: number }
/**
 * What a neighbor may read about a ride: no names, places or exact times. It comes through the town and not from the
 * chain, so nobody can check on-chain that it is what the two people wrote. Fare, offers and deadlines are on the chain.
 */
export interface CaseFile {
  kind: ProblemKind;
  when: Words; // "Tuesday evening"
  planned: Way;
  actual: Way;
  pickupLateMinutes: number | null; // null: not known
  sketch: { x: number; y: number }[]; // 0..1, without streets, both ends cut off
  plannedSketch: { x: number; y: number }[]; // in the same frame; [] if it is too short to draw
  askedCents: number;
  statements: { rider: Words | null; driver: Words | null };
}

export type NewsItem = Told & { n: number; at: ChainMs; ride: Key };
export interface News {
  n: number; // ask for what comes after this one the next time
  clock: Clock;
  changed: Key[]; // accounts that are different since then
  items: NewsItem[]; // oldest first; with `after: 0` everything since the town was founded
}

/** One transaction that touched a ride. `events` are the raw bytes the programs wrote, to be decoded by the app. */
export interface Step { at: ChainMs; signature: string; events: Base64[] }

export type Sent =
  | { sent: 'done' } // also for bytes that have arrived before
  | { sent: 'refused'; program: Key | null; error: number | null } // by the chain; nothing has changed. The number is the program's own
  | { sent: 'sign_again' }; // the blockhash is too old; nothing has changed

/**
 * What the page showed that "Skip ahead" was tapped on. The town goes on by itself in the meantime, and a skip that starts
 * from the next state would pass over it: the ten minutes at the pickup, for example.
 */
export interface Tapped {
  after: number; // the last news in it
  at: ChainMs; // when it was tapped, because some limits pass without a word: the end of a drive, of the wait at the pickup, of the time to answer
}
export type Skipped =
  | { skipped: 'done' }
  /** Not done: there is something newer, or the driver at the car waits for the rider's phone. Look again, and ask again only if the page is still the same. */
  | { skipped: 'news' }
  | { skipped: 'over' }; // not done: what the page waited for has come by itself

export type NextTrip = 'smooth' | 'short' | 'late' | 'no_driver';

export interface Calls {
  hello: { ask: Record<string, never>; answer: Hello };
  join: { ask: { me: Key }; answer: Town }; // founds the town, with $100 for `me`, or finds it again
  accounts: { ask: { town: number; keys: Key[] }; answer: { clock: Clock; accounts: (Account | null)[] } }; // all at one moment, at most 20
  history: { ask: { town: number; ride: Key }; answer: Step[] };
  blockhash: { ask: { town: number }; answer: { blockhash: Key } };
  /**
   * The message as signed, `payer` paying. The town adds the payer's signature only to calls signed by `me`: of rides, or
   * claim_seat, commit_vote and open_vote of jury. All calls of one message are about the same ride or panel.
   * A vote, its salt and its reason stay on the phone until the program lets it be opened; here they would be seen.
   */
  send: { ask: { town: number; message: Base64; signature: Base64 }; answer: Sent };
  /** `keep`: the same driver as before, if these needs are fine for them. null: nobody can take this ride. */
  findDriver: { ask: { town: number; pickup: Place; needs: Needs; keep: Key | null }; answer: DriverFound | null };
  online: { ask: { town: number; on: boolean; at: LngLat }; answer: null };
  decline: { ask: { town: number; ride: Key }; answer: null }; // the rider takes the booking back
  /** `id`: made by the app, so that the same thing told twice counts once. */
  tell: { ask: { town: number; id: string; ride: Key; tell: Tell }; answer: null };
  /** Waits up to 20 seconds for something newer than `after`, if there is nothing yet. */
  news: { ask: { town: number; after: number; wait: boolean }; answer: News };
  addDollars: { ask: { town: number; cents: number }; answer: null };
  practice: { ask: { town: number; speed?: 1 | 10 | 60; nextTrip?: NextTrip }; answer: null };
  /**
   * To the next deadline of this ride, or to the first thing that happens before it. For neighbors: the draw, the seats,
   * the moment votes may be opened, a failed round, the end. null: to `nextAt` of findCase.
   */
  skip: { ask: { town: number; ride: Key | null; tapped?: Tapped }; answer: Skipped }; // without `tapped`: from wherever it is now
  /**
   * For a person who wants to decide: submits waiting draws of practice problems, one after another, until the person is
   * among the ten. No draw is bent: its number was fixed with the report. `draws` is how many it took.
   * ride null: the person was in none of them. New ones can be drawn at `nextAt`, or `why` says what is missing.
   * 'not_now' while the person has as many seats or yeses as the program allows.
   */
  findCase: { ask: { town: number }; answer: { draws: number; ride: Key | null; nextAt: ChainMs | null; why: NoDraw | null } };
  /** Ends the town at once, whatever is still open in it. Only for tests, which found many: the app never asks for it, and the town refuses unless it was started for tests. */
  leave: { ask: { town: number }; answer: null };
}
export type Call = keyof Calls;

export type ErrorCode =
  | 'full' // only for join: as many people as the town can take have rides that are not over
  | 'bad_request' // not a call of this list, or not in its shape
  | 'no_town' // the service was started again, or never had this town
  | 'not_ours' // a message the town will not pay for
  | 'not_now' // the ride, the request or the amount does not allow it
  | 'broken'; // the town's records and the chain disagree, or the chain program has stopped
export type Reply<C extends Call> = { ok: Calls[C]['answer'] } | { error: { code: ErrorCode } };
