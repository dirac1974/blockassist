// Boundaries between screens and the outside world. Frozen: changes go through the lead.
// Screens import @blockassist/core and these ports only. src/state/services.ts picks the adapters.
import type { Car, FareQuote, LngLat, Needs, Person, Place, Ride, RideEvent, Role, RouteInfo, VoteChoice } from '@blockassist/core';

export type Unsubscribe = () => void;

export interface Capabilities {
  practice: boolean; // true: no real cars, people or money. Drives the permanent label.
  safetyTeam: boolean; // false until a staffed line exists
  onChain: boolean; // true only when fares are really held by the rides program; also true for the test program on this computer, together with practice
}

export type RideAction = Exclude<RideEvent,
  { type: 'tick' } | { type: 'no_draw' } | { type: 'panel_seated' } | { type: 'pin_tried' } | { type: 'driver_accepts' } | { type: 'vote' } | { type: 'recuse' } | { type: 'end' }>
  | { type: 'end'; by: Role };

export interface RideNetwork {
  capabilities(): Capabilities;
  /** False while too few people are on the lists for a panel. Then a fixed rule settles what two people cannot. */
  neighborsCanDecide(): boolean;
  quote(pickup: Place, dropoff: Place, needs: Needs): Promise<{ quote: FareQuote; route: RouteInfo; pickupMinutes: number }>;
  /** The same price for other needs: how soon a driver who can take them gets there. */
  pickupFor(quoteId: string, needs: Needs): Promise<{ pickupMinutes: number }>;
  /** `pickupMinutes` is what the person was shown, and becomes the promise. If it no longer holds: 'pickup_changed', and `pickupFor` has the new one. */
  // Also throws 'not_enough_money' and 'signed_out'.
  book(input: { pickup: Place; dropoff: Place; needs: Needs; quoteId: string; pickupMinutes: number }): Promise<Ride>;
  act(rideId: string, action: RideAction): Promise<Ride>; // throws RideError
  concede(rideId: string): Promise<Ride>; // gives the other person the whole fare, for whichever side this phone is on
  /**
   * Like every ride here: without who the reviewers are. A ride this person
   * drove has no rider's name, no places and no way any more once it is over: only the pickup's area and the distance.
   */
  ride(rideId: string): Ride | null;
  myRides(role: Role): Ride[]; // newest first
  activeRide(role: Role): Ride | null; // until the trip has ended
  riderPin(rideId: string): string | null; // the rider's phone only
  driverPosition(rideId: string): { at: LngLat; bearing: number; etaSeconds: number } | null;
  subscribe(cb: () => void): Unsubscribe; // any change; read through the getters above
}

export interface DriverDesk {
  online(): boolean;
  setOnline(on: boolean): Promise<void>;
  currentOffer(): { ride: Ride; pickupMeters: number; pickupMinutes: number; expiresAt: number } | null;
  acceptOffer(rideId: string): Promise<Ride>; // the ride the person has read; 'offer_gone' if another one is offered now
  declineOffer(rideId: string): Promise<void>;
  tryPin(rideId: string, pin: string): Promise<{ ok: boolean; attemptsLeft: number }>;
  lastRide(): Ride | null; // the driver's last ride once it is over, until markSeen
  markSeen(rideId: string): Promise<void>;
  car(): Car | null; // the one this person drives
  wayToPickup(rideId: string): RouteInfo | null; // the road the car takes to the rider, only while on the way
  earnings(): { yoursNowCents: number; arrivingCents: number; rides: Ride[] };
}

// What a reviewer may see. No names, faces, addresses, exact times, ratings or history.
export interface ReviewCase {
  id: string;
  kind: string;
  fareCents: number;
  when: string; // "Tuesday evening"
  planned: { miles: number; minutes: number };
  actual: { miles: number; minutes: number };
  pickupLateMinutes: number | null; // after the time shown at booking; 0 = on time, null = not known
  sketch: { x: number; y: number }[]; // the way the car went: 0..1, street-free, both ends trimmed
  plannedSketch: { x: number; y: number }[]; // the way that was planned, in the same frame; [] if it is too short to draw
  statements: { rider: string | null; driver: string | null };
  askedCents: number | null;
  offeredCents: number | null;
  closesAt: number;
  /**
   * 'waiting': you said yes and gave your answer, but the seats are not given out yet. 'not_needed': others got them, too
   * few said yes, or the two on the ride settled it themselves. 'missed': this phone was closed or offline, or you were signed out, when your answer had to be sent or opened, so it did not count.
   * 'group_undecided': your answer came in time and was opened, but too few in your group gave an amount. If there is time,
   * another group is asked, and the votes in `result` are theirs. Practice without a chain seats at once.
   */
  seat: 'seated' | 'waiting' | 'not_needed' | 'missed' | 'group_undecided';
  phoneMustSend: boolean; // your answer counts only if the app is open and you are signed in when this phone has to send or open it
  myVote: VoteChoice | null;
  /** 'agreed' and 'conceded': the two on the ride were faster than the neighbors. `gaveIn`: who did, if somebody did. */
  result: { how: 'panel' | 'fallback' | 'agreed' | 'conceded'; gaveIn: Role | null; refundCents: number; votes: VoteChoice[] } | null;
}

export interface ReviewDesk {
  cases(): ReviewCase[];
  vote(caseId: string, choice: VoteChoice, reason: string | null): Promise<void>;
  recuse(caseId: string): Promise<void>;
  credits(): number;
  community(): { panels: number; medianHours: number; agreedShare: number; outcomes: { bps: number; count: number }[]; simulated: boolean };
}

export interface Places {
  suggestions(): Place[]; // bundled, familiar places
  search(text: string, near: LngLat): Promise<{ places: Place[]; source: 'live' | 'bundled' }>;
  describe(at: LngLat): Promise<Place>; // reverse lookup
  inServiceArea(at: LngLat): boolean; // false: rides cannot start or end here
}

export interface Router { route(from: LngLat, to: LngLat): Promise<RouteInfo> }

export type Located = { status: 'ok'; at: LngLat } | { status: 'denied' } | { status: 'unavailable' }; // never a made-up position
export interface Locator { current(): Promise<Located> }

export interface Account {
  me(): (Person & { savedPlaces: Place[]; people: { name: string; phone: string }[]; needs: Needs; onboarded: boolean; mode: Role; car: { summary: string } | null }) | null;
  update(patch: Partial<{ firstName: string; savedPlaces: Place[]; people: { name: string; phone: string }[]; needs: Needs; onboarded: boolean; mode: Role }>): Promise<void>;
  reset(): Promise<void>;
  notSaved(): boolean; // true while this phone fails to keep the latest changes
  subscribe(cb: () => void): Unsubscribe;
}

// Getting in. Screens never learn which company does it, or that a wallet is made on the way.
export type Contact = { kind: 'phone'; value: string } | { kind: 'email'; value: string };
export type SignInProblem = 'bad_contact' | 'too_many_codes' | 'wrong_code' | 'code_expired' | 'no_connection' | 'phone_trouble'; // phone_trouble: this phone cannot read or keep what it has saved
export interface SignIn {
  /**
   * Who is signed in on this phone. The contact is shortened: "(•••) •••-0134", "r•••@example.com".
   * samePerson: nobody else was signed in here since. Only then may the app go on where the last person was.
   */
  session(): { contact: string; samePerson: boolean } | null;
  /**
   * A code that was asked for and not used yet; survives a reload. The contact is the full one, so that a mistyped
   * number can be seen. Gone, and the full contact with it, once the code is used, too old, tried too often or cancelled.
   */
  pending(): { contact: Contact; practiceCode: string | null; againAt: number } | null;
  /** Somebody has signed in on this phone before, or used the practice app before accounts existed. False after "Start over". */
  returning(): boolean;
  /**
   * Sends a code. In practice nothing is sent, and the code comes back here to be shown on the page.
   * Each contact has a wait of its own, so switching to another one and back gives no new tries. A real provider has to
   * limit codes and tries for each contact itself: what this phone remembers can be erased by whoever holds it.
   */
  start(contact: Contact): Promise<{ practiceCode: string | null; againAt: number }>; // throws SignInError
  confirm(code: string): Promise<{ isNew: boolean }>; // false: this account was used on this phone before
  cancel(): Promise<void>; // the person has given up signing in: forgets the code and the full contact, not the wait
  signOut(): Promise<void>; // the account's rides and money stay for the next time
  subscribe(cb: () => void): Unsubscribe;
}
export class SignInError extends Error { constructor(public code: SignInProblem, public attemptsLeft: number | null = null) { super(code); } }

// The person's own dollars. A fare moves to "held" when a ride is booked, and from there to whoever it is due to.
export interface MoneyLine {
  id: string;
  at: number;
  kind: 'added' | 'held' | 'returned' | 'fare_paid' | 'fare_earned';
  cents: number; // never negative; `kind` says which way it went
  rideId: string | null;
}
export interface Money {
  free(): number; // cents that can be spent now
  held(): number; // cents set aside for rides that are not settled
  lines(): MoneyLine[]; // newest first
  add(cents: number): Promise<void>; // practice money only; refused when capabilities().practice is false
  accountNumber(): string | null; // the public address, for "How your money is held" only
  /** The key to the test money was damaged or gone when this person signed in. A new one was made, so the account number is another one. True until `newKeyRead`. */
  newKey(): boolean;
  newKeyRead(): Promise<void>;
  subscribe(cb: () => void): Unsubscribe;
}

/** Plain facts about one ride, for the police if the person wants that. */
export interface SafetyNote {
  id: string;
  side: Role; // on which one the person was
  at: number; // when it was kept
  startedAt: number | null; // of the trip, as far as it was known then
  endedAt: number | null;
  car: Pick<Car, 'colorName' | 'make' | 'model' | 'plate'>;
  driver: string | null; // the first name, in a rider's note only
  pickup: Place; // in a driver's note only the middle of the area: who rode and where they went is erased after the ride, so it is not kept here
  dropoff: Place | null;
}
/**
 * Notes on this phone, for the person signed in. Keeping one changes nothing else: no ride, no clock, no money. Nothing is
 * sent, and nobody else can see that it exists. Not even this person's own pages show it, but for the one with the notes.
 */
export interface SafetyNotes {
  list(): SafetyNote[]; // newest first
  keep(rideId: string): Promise<string>; // the id of the note. 'not_found' while the ride has no driver
  remove(id: string): Promise<void>;
  subscribe(cb: () => void): Unsubscribe;
}

// What happens on the next practice ride. It goes back to 'smooth' once a ride has used it.
export type PracticeTrip = 'smooth' | 'short' | 'late' | 'no_driver';

// Practice only: lets one person see every side. Never present when capabilities().practice is false.
export interface PracticeControls {
  speed(): 1 | 10 | 60;
  setSpeed(x: 1 | 10 | 60): void;
  skipToNextDeadline(rideId: string | null): void; // null: to the next made-up problem neighbors are drawn for, where there are draws
  now(): number;
  nextTrip(): PracticeTrip;
  setNextTrip(x: PracticeTrip): void;
  riderSays(rideId: string): string | null; // the digits the simulated rider reads out to you, the driver; the screen adds the words
}

export interface Services {
  network: RideNetwork; driver: DriverDesk; review: ReviewDesk; places: Places; router: Router; locator: Locator; account: Account; signIn: SignIn; money: Money; notes: SafetyNotes;
  practice: PracticeControls | null;
}

// Among the codes: 'no_answer' (the service did not answer and nothing was sent) and 'not_known_yet' (it was sent, and we are still finding out).
export class RideError extends Error { constructor(public code: string) { super(code); } }
