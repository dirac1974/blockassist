import { isCents } from './money';
import { RULES, clockMs } from './rules';
import { awaitDraw, closePanelIfDecided, giveUp, movePanelOn, pay, payConceded } from './settle';
import { suggestRefund } from './suggest';
import type { EpochMs, ErrorCode, Offer, Problem, Ride, RideEvent, RideState, Role, StepResult } from './types';

/** Things the rider or the driver does. The rest is sent by the network: ticks, draws, seats and reviewers' answers. */
export type PersonAction = Exclude<RideEvent['type'], 'tick' | 'no_draw' | 'panel_seated' | 'vote' | 'recuse'>;
type PersonEvent = Extract<RideEvent, { type: PersonAction }>;

const RIDER: readonly Role[] = ['rider'];
const DRIVER: readonly Role[] = ['driver'];
const EITHER: readonly Role[] = ['rider', 'driver'];

// Who may do what, and when. `statement` is not in ride-rules.json: it moves no money.
const MAY: Record<PersonAction, Partial<Record<RideState, readonly Role[]>>> = {
  driver_accepts: { searching: DRIVER },
  driver_arrives: { on_the_way: DRIVER },
  pin_tried: { arrived: DRIVER },
  end: { in_trip: EITHER, safety_hold: EITHER },
  cancel: { searching: RIDER, on_the_way: EITHER, arrived: EITHER },
  all_good: { ended: RIDER },
  report: { ended: EITHER },
  statement: { ended: EITHER, agreeing: EITHER, panel: EITHER },
  offer: { agreeing: EITHER },
  accept_offer: { agreeing: EITHER },
  concede: { agreeing: EITHER, panel: EITHER },
  ask_panel: { agreeing: EITHER },
  safety_report: { on_the_way: EITHER, arrived: EITHER, in_trip: EITHER, ended: EITHER, agreeing: EITHER, panel: EITHER, safety_hold: EITHER },
};
const PERSON_ACTIONS = Object.keys(MAY) as PersonAction[];

export type NewRide = Pick<Ride, 'id' | 'pickup' | 'dropoff' | 'route' | 'quote' | 'needs' | 'rider'>;

export function newRide(input: NewRide, now: EpochMs): Ride {
  if (!isCents(input.quote.totalCents, RULES.fare.maximumCents) || input.quote.totalCents === 0) {
    throw new RangeError(`Not a valid fare: ${input.quote.totalCents}`);
  }
  const { id, pickup, dropoff, route, quote, needs, rider } = input;
  return {
    id, state: 'searching', pickup, dropoff, route, quote, needs, rider,
    driver: null, signWord: null, promisedPickupAt: null,
    bookedAt: now, acceptedAt: null, arrivedAt: null, startedAt: null, endedAt: null,
    endedBy: null, endedMetersFromDropoff: null, pinAttempts: 0,
    problem: null, held: null, settlement: null, stateDeadlineAt: now + clockMs('offerTimeout'), cancelledBy: null,
  };
}

/** When the clock moves this ride on, or null if only a person can, or it is over. */
export const nextDeadline = (ride: Ride): EpochMs | null => ride.stateDeadlineAt;

/**
 * The only way a ride changes. Deadlines up to `now` are applied first, each at its own time, so a late event meets
 * the ride as it really is. An error carries no ride: send `tick` before other events to keep what the clock did.
 */
export function step(ride: Ride, event: RideEvent, now: EpochMs): StepResult {
  const current = applyDeadlines(ride, now);
  switch (event.type) {
    case 'tick': return done(current);
    case 'no_draw': return noDraw(current);
    case 'panel_seated': return seat(current, event.seats, now);
    case 'vote': return vote(current, event, now);
    case 'recuse': return recuse(current, event.reviewerId, now);
    default: {
      const refusal = whyNot(current, event.type, event.by, now);
      return refusal ? refuse(refusal) : act(current, event, now);
    }
  }
}

/** What this person can do right now. Amounts and the kind of problem are only checked by `step`. */
export function availableActions(ride: Ride, role: Role, now: EpochMs): PersonAction[] {
  const current = applyDeadlines(ride, now);
  return PERSON_ACTIONS.filter((action) => whyNot(current, action, role, now) === null);
}

const done = (ride: Ride): StepResult => ({ ok: true, ride });
const refuse = (error: ErrorCode): StepResult => ({ ok: false, error });

function applyDeadlines(ride: Ride, now: EpochMs): Ride {
  let current = ride;
  while (current.stateDeadlineAt !== null && now >= current.stateDeadlineAt) current = applyDeadline(current, current.stateDeadlineAt);
  return current;
}

function applyDeadline(ride: Ride, at: EpochMs): Ride {
  switch (ride.state) {
    case 'in_trip': case 'safety_hold': return endTrip(ride, 'timeout', null, at);
    case 'ended': return pay(ride, 'auto', at, { bps: 0 });
    case 'agreeing': return awaitDraw(ride, 0);
    case 'panel': return movePanelOn(ride, at);
    default: return cancel(ride, 'clock', at);
  }
}

const cancel = (ride: Ride, by: Role | 'clock', at: EpochMs): Ride =>
  ({ ...pay(ride, 'cancelled', at, { bps: 10_000 }), cancelledBy: by });

/** On a safety hold only the trip ends: the fare stays on hold and no payment clock starts. */
function endTrip(ride: Ride, endedBy: 'person' | 'timeout', meters: number | null, at: EpochMs): Ride {
  const ended = { ...ride, endedAt: at, endedBy, endedMetersFromDropoff: meters };
  if (ride.held) return { ...ended, stateDeadlineAt: null };
  const wait = clockMs(endedBy === 'person' ? 'payoutAfterEndedByPerson' : 'payoutAfterEndedByTimeout');
  return { ...ended, state: 'ended', stateDeadlineAt: at + wait };
}

const heldTripGoesOn = (ride: Ride): boolean => ride.held?.from === 'in_trip' && ride.endedAt === null;

const latestOfferFromOther = (ride: Ride, role: Role): Offer | undefined =>
  ride.problem?.offers.filter((o) => o.by !== role).at(-1);

/** Nothing about the event's own content: that is why `availableActions` can use it too. */
function whyNot(ride: Ride, action: PersonAction, role: Role, now: EpochMs): ErrorCode | null {
  const roles = MAY[action][ride.state];
  if (!roles) return 'not_allowed_now';
  if (!roles.includes(role)) return 'wrong_person';
  switch (action) {
    case 'end':
      return ride.state === 'in_trip' || heldTripGoesOn(ride) ? null : 'not_allowed_now';
    case 'cancel':
      return ride.state === 'arrived' && role === 'driver' && now < ride.arrivedAt! + clockMs('driverMayLeaveAfter') ? 'too_early' : null;
    case 'pin_tried':
      return ride.pinAttempts >= RULES.start.maxPinAttempts ? 'locked' : null;
    case 'accept_offer':
      return latestOfferFromOther(ride, role) ? null : 'not_allowed_now';
    case 'statement': {
      // While voting, both sides' words stay as the reviewers first read them.
      const open = ride.problem !== null && ride.problem.panel?.phase !== 'voting';
      return open ? null : 'not_allowed_now';
    }
    default:
      return null;
  }
}

function act(ride: Ride, event: PersonEvent, now: EpochMs): StepResult {
  switch (event.type) {
    case 'driver_accepts': {
      const { driver, signWord, promisedPickupAt } = event;
      return done({ ...ride, state: 'on_the_way', driver, signWord, promisedPickupAt, acceptedAt: now, stateDeadlineAt: now + clockMs('noProgressTimeout') });
    }
    case 'driver_arrives':
      return done({ ...ride, state: 'arrived', arrivedAt: now, stateDeadlineAt: now + clockMs('noProgressTimeout') });
    case 'pin_tried':
      return done(event.matches
        ? { ...ride, state: 'in_trip', startedAt: now, stateDeadlineAt: now + clockMs('tripTimeout') }
        : { ...ride, pinAttempts: ride.pinAttempts + 1 });
    case 'end': return done(endTrip(ride, 'person', knownDistance(event.metersFromDropoff), now));
    case 'cancel': return done(cancel(ride, event.by, now));
    case 'all_good': return done(pay(ride, 'all_good', now, { bps: 0 }));
    case 'report': return report(ride, event, now);
    case 'statement': {
      const problem = ride.problem!;
      return done({ ...ride, problem: { ...problem, ...said(problem, event.by, event.text, now) } });
    }
    case 'offer': {
      if (!isCents(event.refundCents, ride.quote.totalCents)) return refuse('invalid_amount');
      const problem = ride.problem!;
      const offers = [...problem.offers, { by: event.by, refundCents: event.refundCents, at: now }];
      return done({ ...ride, problem: { ...problem, offers } });
    }
    case 'accept_offer': {
      const { refundCents } = latestOfferFromOther(ride, event.by)!;
      return event.refundCents === refundCents ? done(pay(ride, 'agreed', now, { cents: refundCents })) : refuse('offer_changed');
    }
    case 'concede': return done(payConceded(ride, event.by, now));
    case 'ask_panel': return done(awaitDraw(ride, 0));
    case 'safety_report': return done(holdForSafety(ride, event.by, now));
  }
}

const words = (text: string | null): string | null => text?.trim() || null;

type Said = Pick<Problem, 'statement' | 'statementAt'>;
const NOTHING_SAID: Said = { statement: { rider: null, driver: null }, statementAt: { rider: null, driver: null } };

function said(before: Said, by: Role, text: string | null, now: EpochMs): Said {
  const own = words(text);
  return {
    statement: { ...before.statement, [by]: own },
    // Rides saved before this field existed do not have it.
    statementAt: { ...NOTHING_SAID.statementAt, ...before.statementAt, [by]: own === null ? null : now },
  };
}
const knownDistance = (meters: number | null): number | null =>
  (meters !== null && Number.isFinite(meters) && meters >= 0 ? meters : null);

type Report = Extract<RideEvent, { type: 'report' }>;

/**
 * A lost item, or a report that asks for no amount, is a note between the two people: the ride stays `ended`, its
 * payment clock keeps running, and either of them can still ask for an amount, which then takes the note's place.
 * `unsafe` only comes from safety_report.
 */
function report(ride: Ride, event: Report, now: EpochMs): StepResult {
  const lostItem = event.kind === 'lost_item';
  const isNote = lostItem || event.askedCents === null;
  if (event.kind === 'unsafe' || (isNote && ride.problem)) return refuse('not_allowed_now');
  if (event.askedCents !== null && (lostItem || !isCents(event.askedCents, ride.quote.totalCents))) return refuse('invalid_amount');

  const problem: Problem = {
    kind: event.kind, reportedBy: event.by, reportedAt: now, askedCents: event.askedCents,
    ...said(NOTHING_SAID, event.by, event.statement, now),
    suggestion: isNote ? null : suggestRefund(ride),
    offers: [], panel: null,
    deadlineAt: isNote ? ride.stateDeadlineAt! : now + clockMs('disputeDeadline'),
  };
  if (isNote) return done({ ...ride, problem });
  return done({ ...ride, state: 'agreeing', problem, stateDeadlineAt: now + clockMs('agreeWindow') });
}

/**
 * The fare stays on hold with no deadline. What was already said is kept, but a running panel is dropped so that no
 * neighbor sees the case and its half-finished votes are never shown. A trip under way goes on, with its own clock.
 * Reporting again is never an error; only the first report of each side is kept.
 */
function holdForSafety(ride: Ride, by: Role, now: EpochMs): Ride {
  if (ride.held) {
    const known = ride.held.by === by || ride.held.alsoAt !== undefined;
    return known ? ride : { ...ride, held: { ...ride.held, alsoAt: now } };
  }
  const before = ride.problem;
  const problem: Problem = {
    askedCents: before?.askedCents ?? null,
    statement: before?.statement ?? NOTHING_SAID.statement,
    statementAt: before?.statementAt ?? NOTHING_SAID.statementAt,
    suggestion: before?.suggestion ?? null,
    offers: before?.offers ?? [],
    deadlineAt: before?.deadlineAt ?? now + clockMs('disputeDeadline'),
    kind: 'unsafe', reportedBy: by, reportedAt: now, panel: null,
  };
  return {
    ...ride, state: 'safety_hold', problem, held: { from: ride.state, at: now, by },
    stateDeadlineAt: ride.state === 'in_trip' ? ride.stateDeadlineAt : null,
  };
}

/**
 * What one side may see of a safety report. Somebody still in the car with the person they reported must not be given
 * away, so until the trip ends the other side sees an ordinary trip. Afterwards they see that the ride is on hold,
 * since the moment they could first know, but not who reported it. Never pass a view to `step`.
 */
export function viewFor(ride: Ride, role: Role): Ride {
  const { held } = ride;
  if (!held) return ride;
  const { from } = held;
  const reportedAt = held.by === role ? held.at : held.alsoAt;
  if (reportedAt !== undefined) {
    return { ...ride, held: { from, at: reportedAt, by: role }, problem: { ...ride.problem!, reportedBy: role, reportedAt } };
  }
  if (heldTripGoesOn(ride)) return { ...ride, state: 'in_trip', held: null, problem: null };
  return { ...ride, held: { from, at: from === 'in_trip' ? ride.endedAt! : held.at }, problem: null };
}

type Seats = Extract<RideEvent, { type: 'panel_seated' }>['seats'];

/** The lists are too short. They cannot change for this ride any more, so a second draw would not help. */
function noDraw(ride: Ride): StepResult {
  const phase = ride.state === 'panel' ? ride.problem!.panel!.phase : null;
  return phase === 'waiting' || phase === 'seating' ? done(giveUp(ride)) : refuse('not_allowed_now');
}

/** Who will sit. Voting starts only when the time to say yes is over, and only with enough people. */
function seat(ride: Ride, seats: Seats, now: EpochMs): StepResult {
  const panel = ride.state === 'panel' ? ride.problem!.panel! : null;
  if (panel?.phase !== 'seating' || panel.seats.length > 0 || seats.length > RULES.panel.seats) return refuse('not_allowed_now');
  const ids = new Set(seats.map((s) => s.reviewerId));
  if (ids.size !== seats.length || ids.has(ride.rider.id) || ids.has(ride.driver!.id)) return refuse('wrong_person');
  return done(withSeats(ride, () => seats.map(({ reviewerId, simulated }) => ({ reviewerId, simulated, acceptedAt: now, vote: null, reason: null }))));
}

/** The seat this reviewer can still use, or why there is none. */
function openSeat(ride: Ride, reviewerId: string): ErrorCode | null {
  if (ride.state !== 'panel' || ride.problem!.panel!.phase !== 'voting') return 'not_allowed_now';
  const mine = ride.problem!.panel!.seats.find((s) => s.reviewerId === reviewerId);
  if (!mine) return 'not_on_panel';
  return mine.vote === null ? null : 'already_voted';
}

function vote(ride: Ride, event: Extract<RideEvent, { type: 'vote' }>, now: EpochMs): StepResult {
  const refusal = openSeat(ride, event.reviewerId);
  if (refusal) return refuse(refusal);
  if (event.choice !== 'cannot_tell' && !RULES.panel.choicesBps.includes(event.choice)) return refuse('invalid_amount');
  return done(closePanelIfDecided(withSeats(ride, (seats) => seats.map((s) =>
    (s.reviewerId === event.reviewerId ? { ...s, vote: event.choice, reason: words(event.reason) } : s))), now));
}

/** Stepping aside gives up the seat. The people left can still decide if there are enough of them. */
function recuse(ride: Ride, reviewerId: string, now: EpochMs): StepResult {
  const refusal = openSeat(ride, reviewerId);
  if (refusal) return refuse(refusal);
  return done(closePanelIfDecided(withSeats(ride, (seats) => seats.filter((s) => s.reviewerId !== reviewerId)), now));
}

type PanelSeats = NonNullable<Problem['panel']>['seats'];

function withSeats(ride: Ride, change: (seats: PanelSeats) => PanelSeats): Ride {
  const problem = ride.problem!;
  const panel = problem.panel!;
  return { ...ride, problem: { ...problem, panel: { ...panel, seats: change(panel.seats) } } };
}
