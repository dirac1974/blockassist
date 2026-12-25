// The shared vocabulary of the ride app. Frozen: changes go through the lead.
// Pure data only: no React, network, clock or randomness anywhere in core/.

export type Cents = number; // integer
export type Bps = number; // integer 0..10000
export type EpochMs = number;
export type LngLat = readonly [number, number];
export type Role = 'rider' | 'driver';

export interface Place {
  id: string;
  name: string; // "Desert Springs Hospital"
  detail: string; // "2075 E Flamingo Rd"
  at: LngLat;
  kind: 'home' | 'saved' | 'medical' | 'shop' | 'airport' | 'fun' | 'food' | 'worship' | 'address' | 'pin';
}

export interface RouteInfo {
  points: LngLat[];
  meters: number;
  seconds: number;
  source: 'live' | 'bundled' | 'estimate';
}

export interface FareQuote {
  id: string;
  formulaVersion: number;
  totalCents: Cents;
  lines: { kind: 'base' | 'distance' | 'time' | 'minimum' | 'rounding' | 'maximum'; cents: Cents }[]; // 'maximum' is negative
  meters: number;
  seconds: number;
}

export interface Needs {
  wheelchair: boolean; // needs a car that takes a wheelchair or scooter
  walker: boolean; // folding walker or wheelchair in the boot
  doorHelp: boolean; // help to and from the door
  serviceAnimal: boolean;
}

export interface Person {
  id: string;
  firstName: string;
  photo: string | null; // asset key
  ridesCompleted: number;
  ridesAllGood: number;
}

export interface Car { colorName: string; colorHex: string; make: string; model: string; plate: string; wheelchairReady: boolean }
export interface Driver extends Person { car: Car }

export type RideState =
  | 'searching' | 'on_the_way' | 'arrived' | 'in_trip' | 'ended'
  | 'agreeing' | 'panel' | 'safety_hold' | 'settled' | 'cancelled';

export type ProblemKind =
  | 'wrong_charge' | 'wrong_place' | 'wrong_route' | 'very_late' | 'no_show' // panel may decide
  | 'car_condition' | 'behaviour' | 'damage_or_mess' | 'something_else' // panel may decide
  | 'lost_item' // goes to the driver, never a panel
  | 'unsafe'; // never a panel: safety_hold

export interface Offer { by: Role; refundCents: Cents; at: EpochMs }

export type VoteChoice = 0 | 2500 | 5000 | 7500 | 10000 | 'cannot_tell';

export interface PanelSeat {
  reviewerId: string; // pseudonymous
  simulated: boolean;
  acceptedAt: EpochMs | null;
  vote: VoteChoice | null; // engine-internal until the panel closes
  reason: string | null;
}

export interface Panel {
  round: number; // 0, then 1 after a redraw
  phase: 'seating' | 'voting' | 'closed';
  phaseEndsAt: EpochMs;
  seats: PanelSeat[];
}

export interface Problem {
  kind: ProblemKind;
  reportedBy: Role;
  reportedAt: EpochMs;
  askedCents: Cents | null; // what the reporter thinks is fair, null = "just want it known": a note, the ride stays `ended`
  statement: { rider: string | null; driver: string | null };
  statementAt: { rider: EpochMs | null; driver: EpochMs | null }; // when those words were written, null without words
  suggestion: { ruleId: string; refundCents: Cents } | null;
  offers: Offer[];
  panel: Panel | null;
  deadlineAt: EpochMs; // disputeDeadline
}

export interface Settlement {
  how: 'all_good' | 'auto' | 'agreed' | 'conceded' | 'panel' | 'fallback' | 'cancelled';
  refundBps: Bps | null;
  refundCents: Cents;
  driverCents: Cents;
  at: EpochMs;
  votes?: VoteChoice[]; // totals only, order removed
  concededBy?: Role; // only with 'conceded': this person gave the other one everything
}

/** Why a ride is in `safety_hold`. Screens get it through viewFor, which leaves out what a side may not know. */
export interface Held {
  from: RideState; // if 'in_trip', the trip itself goes on until `endedAt` is set
  at: EpochMs;
  by?: Role; // always set in the engine; missing in the view of the side that did not report
  alsoAt?: EpochMs; // engine only: when the other side reported too
}

export interface Ride {
  id: string;
  state: RideState;
  pickup: Place;
  dropoff: Place;
  route: RouteInfo;
  quote: FareQuote;
  needs: Needs;
  rider: Person;
  driver: Driver | null;
  signWord: string | null; // both phones, once the driver is chosen
  promisedPickupAt: EpochMs | null;
  bookedAt: EpochMs;
  acceptedAt: EpochMs | null;
  arrivedAt: EpochMs | null;
  startedAt: EpochMs | null;
  endedAt: EpochMs | null;
  endedBy: 'person' | 'timeout' | null;
  endedMetersFromDropoff: number | null; // record only, never settles money
  pinAttempts: number;
  problem: Problem | null;
  held: Held | null; // set exactly while the state is `safety_hold`
  settlement: Settlement | null;
  stateDeadlineAt: EpochMs | null; // when the clock moves this ride on
  cancelledBy: Role | 'clock' | null;
}

export type RideEvent =
  | { type: 'driver_accepts'; by: 'driver'; driver: Driver; signWord: string; promisedPickupAt: EpochMs }
  | { type: 'driver_arrives'; by: 'driver' }
  | { type: 'pin_tried'; by: 'driver'; matches: boolean } // the rider's phone checks; the engine only learns the outcome
  | { type: 'end'; by: Role; metersFromDropoff: number | null }
  | { type: 'cancel'; by: Role }
  | { type: 'all_good'; by: 'rider' }
  | { type: 'report'; by: Role; kind: ProblemKind; askedCents: Cents | null; statement: string | null }
  | { type: 'statement'; by: Role; text: string }
  | { type: 'offer'; by: Role; refundCents: Cents }
  | { type: 'accept_offer'; by: Role; refundCents: Cents } // the amount this person saw and agreed to
  | { type: 'concede'; by: Role } // the other person gets the whole fare; possible until the ride is settled
  | { type: 'ask_panel'; by: Role }
  | { type: 'panel_seated'; seats: { reviewerId: string; simulated: boolean }[] } // [] = pool too small
  | { type: 'vote'; reviewerId: string; choice: VoteChoice; reason: string | null }
  | { type: 'recuse'; reviewerId: string }
  | { type: 'safety_report'; by: Role }
  | { type: 'tick' }; // the clock: applies any deadline that has passed

export type ErrorCode =
  | 'not_allowed_now' | 'wrong_person' | 'too_early' | 'locked' | 'invalid_amount'
  | 'offer_changed' // the other side's latest offer is no longer the amount being accepted
  | 'already_voted' | 'not_on_panel';

export type StepResult =
  | { ok: true; ride: Ride }
  | { ok: false; error: ErrorCode };

export interface PoolMember {
  id: string;
  role: Role;
  accountAgeDays: number;
  completedRides: number;
  distinctPartners: number;
  openSeats: number;
  seatsLast30Days: number;
  resting: boolean;
  staff: boolean;
  linkedTo: string[]; // people sharing a ride within the lookback, device, address, payment or referral
}
