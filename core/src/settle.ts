import { refundFor, splitFare } from './money';
import { tally } from './panel';
import { RULES, clockMs } from './rules';
import type { Bps, Cents, EpochMs, Offer, PanelSeat, Ride, Role, Settlement, VoteChoice } from './types';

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

// The functions below run only in `agreeing` and `panel`, where a ride always has a problem.

export const openSeating = (ride: Ride, round: number, at: EpochMs): Ride =>
  openPhase(ride, { round, phase: 'seating', seats: [] }, at + clockMs('panelSeating'));

export const openVoting = (ride: Ride, seats: PanelSeat[], at: EpochMs): Ride =>
  openPhase(ride, { round: ride.problem!.panel!.round, phase: 'voting', seats }, at + clockMs('panelVoting'));

function openPhase(ride: Ride, panel: { round: number; phase: 'seating' | 'voting'; seats: PanelSeat[] }, endsAt: EpochMs): Ride {
  const problem = ride.problem!;
  const phaseEndsAt = Math.min(endsAt, problem.deadlineAt);
  return { ...ride, state: 'panel', problem: { ...problem, panel: { ...panel, phaseEndsAt } }, stateDeadlineAt: phaseEndsAt };
}

const votesOf = (seats: readonly PanelSeat[]): VoteChoice[] => seats.flatMap((s) => (s.vote === null ? [] : [s.vote]));

/** Closes voting: the middle answer if enough neighbors could tell, else a new panel or the fallback. */
export function closePanel(ride: Ride, at: EpochMs): Ride {
  const votes = votesOf(ride.problem!.panel!.seats);
  const result = tally(votes);
  if (!result.ok) return panelFellShort(ride, at);
  const inOrder = [...votes].sort((a, b) => sortKey(a) - sortKey(b));
  return pay(withClosedPanel(ride, at), 'panel', at, { bps: result.bps }, inOrder);
}

const sortKey = (vote: VoteChoice): number => (vote === 'cannot_tell' ? Infinity : vote);

export function panelFellShort(ride: Ride, at: EpochMs): Ride {
  const { panel, deadlineAt } = ride.problem!;
  if (panel!.round < RULES.panel.maxRedraws && at < deadlineAt) return openSeating(ride, panel!.round + 1, at);
  return payFallback(ride, at);
}

export const payFallback = (ride: Ride, at: EpochMs): Ride =>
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
