import { RULES, formatUsd } from '@blockassist/core';
import { useT } from '@/i18n';
import type { ReviewCase } from '@/ports';
import { useMe, useReviewCases, useReviewCredits, useServices } from '@/state';
import { EmptyState, FactRow, List, ListRow, Screen, Section, Text } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';
import { useKindName } from './useKindName';
import { SkipWait } from '../problem/SkipWait';
import { useWhen } from '../problem/when';

const CREDIT = formatUsd(RULES.panel.reviewerCreditCents, { short: true });

/** The cases a neighbor was asked about, what became of the ones they answered, and thanks. No pressure, no counters. */
export default function Desk() {
  const t = useT('reviewer');
  const cases = useReviewCases();
  const credits = useReviewCredits();
  const me = useMe();
  const drawn = useServices().network.capabilities().onChain; // then cases come only when the lot falls on this person
  if (!me?.onboarded) return <SignInFirst />;
  const waiting = cases.filter((x) => !x.result && x.myVote === null);
  const sent = cases.filter((x) => !x.result && x.myVote !== null);
  const closed = cases.filter((x) => x.result);
  return (
    <Screen
      back={{ to: '/me' }}
      title={waiting.length > 0 ? t('desk.title') : t('desk.quiet')}
      lead={waiting.length > 0 ? t('desk.lead', { credit: CREDIT }) : undefined}
    >
      {waiting.length > 0 ? <Section title={t('desk.waiting')}><CaseList cases={waiting} /></Section> : <EmptyState title={t('desk.empty')} body={t('desk.emptyBody')} />}
      {drawn && waiting.length + sent.length === 0 ? <SkipWait rideId={null} /> : null}
      {sent.length > 0 ? <Section title={t('desk.sent')}><CaseList cases={sent} /></Section> : null}
      {closed.length > 0 ? <Section title={t('desk.closed')}><CaseList cases={closed} /></Section> : null}
      {credits > 0 ? (
        <Section gap={0}>
          <FactRow label={t('desk.credit')} value={formatUsd(credits)} money strong />
          <Text variant="small" tone="soft">{t('desk.practiceCredit')}</Text>
        </Section>
      ) : null}
      <ListRow icon="community" title={t('desk.how')} to="/community" />
    </Screen>
  );
}

function CaseList({ cases }: { cases: readonly ReviewCase[] }) {
  const t = useT('reviewer');
  const kindName = useKindName();
  const when = useWhen();
  return (
    <List>
      {cases.map((x) => (
        <ListRow
          key={x.id}
          icon="decide"
          title={kindName(x.kind)}
          detail={x.result ? t('desk.back', { amount: formatUsd(x.result.refundCents) }) : `${x.when}. ${t('desk.until', { when: when(x.closesAt) })}`}
          value={formatUsd(x.fareCents)}
          to={{ pathname: '/review/[id]', params: { id: x.id } }}
        />
      ))}
    </List>
  );
}
