import { formatUsd, type Ride, type Role } from '@blockassist/core';
import type { useT } from '@/i18n';
import type { TimelineStep } from '@/ui';
import { nameOf, nobodyDrawn, otherSide, saidNo, turnOf } from './sides';

type T = ReturnType<typeof useT<'problem'>>;

/** Who gave in, in one sentence. Only the person who reported can have dropped the problem. */
export function whoGaveIn(ride: Ride, role: Role, t: T): string {
  const by = ride.settlement?.concededBy;
  const name = nameOf(ride, otherSide(role), t);
  if (by === 'driver') return role === 'driver' ? t('gaveIn.backMe') : t('gaveIn.backOther', { name });
  if (ride.problem?.reportedBy === 'rider') return role === 'rider' ? t('gaveIn.dropMe') : t('gaveIn.dropOther', { name });
  return role === 'rider' ? t('gaveIn.payMe') : t('gaveIn.payOther', { name });
}

/** What happened with a problem about money, and what comes next, seen by one of the two people on the ride. */
export function storyOf(ride: Ride, role: Role, t: T, say: { onItsOwn: (ms: number) => string; inside: (ms: number) => string; then: string }): TimelineStep[] {
  const problem = ride.problem!;
  const { panel, offers, askedCents, reportedBy, reportedAt } = problem;
  const name = nameOf(ride, otherSide(role), t);
  const mine = reportedBy === role;
  const steps: TimelineStep[] = [];
  const done = (title: string, at: number, detail?: string) => steps.push({ title, when: say.onItsOwn(at), detail, state: 'done' });
  const next = (title: string) => steps.push({ title, state: 'next' });
  const until = (title: string, at: number | null) =>
    steps.push({ title, when: at === null ? undefined : t('story.until', { when: say.inside(at) }), state: 'now' });

  const amountStep = (by: Role, cents: number): string => {
    const amount = formatUsd(cents);
    if (by === role) return by === 'rider' ? t('story.askedMe', { amount }) : t('story.offeredMe', { amount });
    return by === 'rider' ? t('story.askedOther', { name, amount }) : t('story.offeredOther', { name, amount });
  };

  done(mine ? t('story.reportedMe') : t('story.reportedOther', { name }), reportedAt, t(`kind.${problem.kind}`));
  // The amount asked for in the report is usually sent as the first offer as well: say it once.
  const sentTwice = offers[0]?.by === reportedBy && offers[0].refundCents === askedCents;
  if (askedCents !== null && !sentTwice) done(amountStep(reportedBy, askedCents), reportedAt);
  for (const offer of offers) done(amountStep(offer.by, offer.refundCents), offer.at);

  const no = saidNo(problem, role);
  if (no) done(t('story.no', { name }), problem.statementAt[otherSide(role)]!);
  if (ride.state === 'agreeing') {
    until(no ? t('story.yourChoice') : turnOf(problem) === role ? t('story.yourTurn') : t('story.theirTurn', { name }), ride.stateDeadlineAt);
    next(t('story.thenNeighbors', { then: say.then }));
    return steps;
  }

  const silent = mine && problem.statement[otherSide(role)] === null && offers.every((o) => o.by === role);
  if (panel && silent) steps.push({ title: t('story.silent', { name }), state: 'done' });
  if (panel && (panel.round > 0 || panel.noOthers)) steps.push({ title: t('story.firstFailed'), state: 'done' });
  if (panel?.phase === 'failed') steps.push({ title: panel.round > 0 ? t('story.secondFailed') : panel.noOthers ? t('panel.noOthers') : t('story.noLists'), state: 'done' });
  const seatedAt = panel?.seats[0]?.acceptedAt ?? null;
  if (seatedAt !== null) done(t('story.seated', { count: panel!.seats.length }), seatedAt);
  if (ride.state === 'panel') {
    const { phase, phaseEndsAt } = panel!;
    const at = (title: string) => steps.push({ title, when: say.onItsOwn(phaseEndsAt), state: 'now' });
    if (phase === 'failed') {
      at(t('story.rule'));
      return steps;
    }
    if (phase === 'waiting') at(t('story.draw'));
    if (phase === 'seating') until(t('story.finding'), phaseEndsAt);
    if (phase === 'voting') until(t('story.deciding'), phaseEndsAt);
    else next(t('story.thenDecide'));
    next(t('story.thenSee'));
    return steps;
  }

  if (ride.settlement) {
    const { how, refundCents, at } = ride.settlement;
    const amount = formatUsd(refundCents);
    if (how === 'agreed') done(t('story.agreed', { amount }), at);
    if (how === 'conceded') done(whoGaveIn(ride, role, t), at);
    if (how === 'panel') done(t('story.decided', { amount }), at);
    if (how === 'fallback') done(t(nobodyDrawn(panel) ? 'story.fallbackNone' : 'story.fallback', { amount }), at);
  }
  return steps;
}

/** The fixed rule for this ride, in one sentence, with the amount if there is one. */
export function ruleOf({ startedAt, problem }: Ride, t: T): string {
  if (startedAt === null) return t('result.ruleNotStarted');
  const offered = problem!.offers.filter((o) => o.by === 'driver').map((o) => o.refundCents);
  return offered.length > 0 ? t('result.ruleOffered', { amount: formatUsd(Math.max(...offered)) }) : t('result.ruleNothing');
}
