import { refundFor, splitFare } from './money';
import { tally } from './panel';
import { RULES, clockMs } from './rules';
import type { Bps, Cents, EpochMs, Offer, Panel, PanelSeat, Ride, Role, Settlement, VoteChoice } from './types';

/** Ends the ride and splits the fare. `refundBps` is null when the amount came from an offer in dollars. */
export function pay(
  ride: Ride, how: Settlement['how'], at: EpochMs,
  refund: { bps: Bps } | { cents: Cents }, votes?: VoteChoice[],
): Ride {
  const fare = ride.quote.totalCents;
  const refundCents = 'bps' in refund ? refundFor(fare, refund.bps) : refund.cents;
  const settlement: Settlement = {
    how, refundBps: 'bps' in refund ? refund.bps : null, ...splitFare(fare, refundCents), at, ...(votes ? { votes } : {}),
  };
  return { ...ride, state: how === 'cancelled' ? 'cancelled' : 'settled', settlement, stateDeadlineAt: null };
}

/** What happens when neighbors cannot decide. Offers by the rider never count here. */
export function fallbackRefund(trip: { started: boolean; offers: readonly Offer[] }): { bps: Bps } | { cents: Cents } {
  if (!trip.started) return { bps: 10_000 };
  const signed = trip.offers.filter((o) => o.by === 'driver').map((o) => o.refundCents);
  return signed.length > 0 ? { cents: Math.max(...signed) } : { bps: 0 };
}

const seconds = (n: number): number => n * 1000;

/**
 * When the neighbors of a problem are drawn and when it is over. Both draws are fixed by the time of the report, however
 * early a side asked for the neighbors or the first group gave up: on-chain each one waits for a random number that is
 * published at that moment.
 */
export function panelTimes(reportedAt: EpochMs): { firstDraw: EpochMs; firstDecision: EpochMs; secondDraw: EpochMs; settledBy: EpochMs } {
  const firstDraw = reportedAt + seconds(RULES.panel.firstDrawAfter);
  const firstDecision = firstDraw + clockMs('panelSeating') + clockMs('panelVoting');
  return {
    firstDraw, firstDecision,
    secondDraw: firstDecision + clockMs('panelOpening') + seconds(RULES.panel.redrawAfter),
    settledBy: reportedAt + clockMs('disputeDeadline'),
  };
}

// The functions below run only in `agreeing` and `panel`, where a ride always has a problem.

export function awaitDraw(ride: Ride, round: number): Ride {
  const { firstDraw, secondDraw } = panelTimes(ride.problem!.reportedAt);
  return openPhase(ride, { round, phase: 'waiting', seats: [] }, round === 0 ? firstDraw : secondDraw);
}

/** Nobody else is asked. The fare waits for the end of the 7 days, and then the fallback divides it. */
export const giveUp = (ride: Ride): Ride => openPhase(ride, { ...ride.problem!.panel!, phase: 'failed' }, ride.problem!.deadlineAt);

function openPhase(ride: Ride, panel: Omit<Panel, 'phaseEndsAt'>, endsAt: EpochMs): Ride {
  const problem = ride.problem!;
  const phaseEndsAt = Math.min(endsAt, problem.deadlineAt);
  return { ...ride, state: 'panel', problem: { ...problem, panel: { ...panel, phaseEndsAt } }, stateDeadlineAt: phaseEndsAt };
}

/** The time of a phase is up. A decision counts strictly before the 7 days are over. */
export function movePanelOn(ride: Ride, at: EpochMs): Ride {
  const { deadlineAt } = ride.problem!;
  const panel = ride.problem!.panel!;
  if (at >= deadlineAt) return payFallback(ride, at);
  if (panel.phase === 'waiting') return openPhase(ride, { ...panel, phase: 'seating' }, at + clockMs('panelSeating'));
  if (panel.phase === 'voting') return closePanel(ride, at);
  return panel.seats.length < RULES.panel.quorum ? roundFailed(ride) : openPhase(ride, { ...panel, phase: 'voting' }, at + clockMs('panelVoting'));
}

const roundFailed = (ride: Ride): Ride => {
  const { round } = ride.problem!.panel!;
  return round < RULES.panel.maxRedraws ? awaitDraw(ride, round + 1) : giveUp(ride);
};

const votesOf = (seats: readonly PanelSeat[]): VoteChoice[] => seats.flatMap((s) => (s.vote === null ? [] : [s.vote]));

/** Closes voting: the middle answer if enough neighbors could tell, else a new panel, or none. */
function closePanel(ride: Ride, at: EpochMs): Ride {
  const votes = votesOf(ride.problem!.panel!.seats);
  const result = tally(votes);
  if (!result.ok) return roundFailed(ride);
  const inOrder = [...votes].sort((a, b) => sortKey(a) - sortKey(b));
  return pay(withClosedPanel(ride, at), 'panel', at, { bps: result.bps }, inOrder);
}

const sortKey = (vote: VoteChoice): number => (vote === 'cannot_tell' ? Infinity : vote);

const payFallback = (ride: Ride, at: EpochMs): Ride =>
  pay(withClosedPanel(ride, at), 'fallback', at, fallbackRefund({ started: ride.startedAt !== null, offers: ride.problem!.offers }));

/** Gives the other person everything. A panel that was at work stops, and its votes decide nothing. */
export function payConceded(ride: Ride, by: Role, at: EpochMs): Ride {
  const paid = pay(ride.state === 'panel' ? withClosedPanel(ride, at) : ride, 'conceded', at, { bps: by === 'driver' ? 10_000 : 0 });
  return { ...paid, settlement: { ...paid.settlement!, concededBy: by } };
}

function withClosedPanel(ride: Ride, at: EpochMs): Ride {
  const problem = ride.problem!;
  return { ...ride, problem: { ...problem, panel: { ...problem.panel!, phase: 'closed', phaseEndsAt: at } } };
}

/** Votes stay sealed until the time is up, unless waiting cannot change anything. */
export function closePanelIfDecided(ride: Ride, at: EpochMs): Ride {
  const { seats } = ride.problem!.panel!;
  const waiting = seats.filter((s) => s.vote === null).length;
  const usable = votesOf(seats).filter((v) => v !== 'cannot_tell').length;
  return waiting === 0 || usable + waiting < RULES.panel.quorum ? closePanel(ride, at) : ride;
}
