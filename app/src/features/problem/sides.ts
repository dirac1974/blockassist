import { choiceAmounts, type Bps, type Cents, type Panel, type Problem, type Ride, type Role } from '@blockassist/core';
import type { useT } from '@/i18n';

export const otherSide = (role: Role): Role => (role === 'rider' ? 'driver' : 'rider');

/** Which side of this ride the person holding the phone is on. */
export const sideOf = (ride: Ride, myId: string | undefined): Role => (ride.driver && ride.driver.id === myId ? 'driver' : 'rider');

/**
 * A driver's phone forgets the rider's name when the ride is over: from then on it is "your rider".
 * Empty only while no driver has been found, when no problem can be reported yet.
 */
export const nameOf = (ride: Ride, role: Role, t: ReturnType<typeof useT<'problem'>>): string =>
  (role === 'rider' ? ride.rider.firstName || t('who.rider') : ride.driver?.firstName ?? '');

/** The amount somebody stands for now: their latest offer, or what they asked for when they reported. */
export function wants(problem: Problem, role: Role): Cents | null {
  const offered = problem.offers.filter((o) => o.by === role).at(-1);
  return offered?.refundCents ?? (problem.reportedBy === role ? problem.askedCents : null);
}

/** Nobody was ever asked, or nobody else after the first group: then nobody "could not decide". */
export const nobodyDrawn = (panel: Panel | null | undefined): boolean => panel?.round === 0 && (panel.phase === 'failed' || panel.phase === 'closed');

/** Which of the sentences about that is true: the ending of its key. '' while neighbors were drawn and one group is the last word. */
export const noneDrawn = (panel: Panel | null | undefined): '' | 'None' | 'NoOthers' => (!nobodyDrawn(panel) ? '' : panel?.noOthers ? 'NoOthers' : 'None');

/** An amount can only be accepted once it was sent as an offer. */
export const canAccept = (problem: Problem, role: Role): boolean => problem.offers.some((o) => o.by !== role);

/** Who has to answer: the side that did not speak last. */
export function turnOf(problem: Problem): Role {
  return otherSide(problem.offers.at(-1)?.by ?? problem.reportedBy);
}

/** The other side had your amount in front of them and sent words instead of a yes or another amount: that is a no. */
export function saidNo(problem: Problem, role: Role): boolean {
  const other = otherSide(role);
  const mine = problem.offers.at(-1)?.at ?? problem.reportedAt;
  return turnOf(problem) === other && (problem.statementAt[other] ?? 0) > mine;
}

/** Amounts that are a real answer: more than the other side stands for, and not what you already said. */
export function amountsToOffer(ride: Ride, role: Role): { cents: Cents; middle: boolean; bps: Bps | null }[] {
  const problem = ride.problem!;
  const theirs = wants(problem, otherSide(role));
  const mine = wants(problem, role);
  const better = (cents: number) => cents !== mine && (theirs === null || (role === 'rider' ? cents > theirs : cents < theirs));
  const shares = choiceAmounts(ride.quote.totalCents).map((a) => ({ cents: a.refundCents, middle: false, bps: a.bps as Bps | null }));
  const start = mine ?? (role === 'rider' ? ride.quote.totalCents : 0);
  const middle = theirs === null ? [] : [{ cents: Math.round((theirs + start) / 2), middle: true, bps: null }];
  const all = [...middle, ...shares].filter((a) => better(a.cents));
  return all.filter((a, i) => all.findIndex((b) => b.cents === a.cents) === i).sort((a, b) => a.cents - b.cents);
}
