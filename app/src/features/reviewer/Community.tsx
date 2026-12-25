import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { RULES, formatUsd } from '@blockassist/core';
import { useT } from '@/i18n';
import { useCommunity, useMe, useServices } from '@/state';
import { Button, FactRow, List, Notice, Screen, Section, Text, radius, space, useTheme } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';

const { clocks, panel } = RULES;
const HOUR = 3600;
const DAY = 24 * HOUR;
const ASKED = panel.seats * panel.invitesPerSeat;

/** Read-only: how neighbors decide, the real rules, results so far, and what this version cannot do yet. */
export default function Community() {
  const router = useRouter();
  const t = useT('reviewer');
  const me = useMe();
  const { practice } = useServices();
  if (!me?.onboarded) return <SignInFirst />;
  const hours = (seconds: number) => t('community.rule.hours', { count: seconds / HOUR });
  const limits = (['group', 'final', 'safety', 'prices'] as const).map((id) => ({ id, title: t(`community.limit.${id}`), body: t(`community.limit.${id}Body`) }));
  return (
    <Screen back={{ to: '/me' }} title={t('community.title')} lead={t('community.lead')} footer={<Button label={t('community.review')} onPress={() => router.push('/review')} />}>
      <Section title={t('community.steps')}>
        <Steps
          label={t('community.steps')}
          steps={[
            t('community.step1'), t('community.step2', { hours: clocks.agreeWindow / HOUR }), t('community.step3', { asked: ASKED, side: ASKED / 2 }),
            t('community.step4', { seats: panel.seats }), t('community.step5'),
          ]}
        />
        <Notice title={t('community.safety')} />
      </Section>

      <Results />

      <Section title={t('community.rules')} gap={space.lg}>
        <View>
          <FactRow label={t('community.rule.agree')} value={hours(clocks.agreeWindow)} />
          <FactRow label={t('community.rule.draw')} value={hours(panel.firstDrawAfter)} />
          <FactRow label={t('community.rule.seating')} value={hours(clocks.panelSeating)} />
          <FactRow label={t('community.rule.voting')} value={hours(clocks.panelVoting)} />
          <FactRow label={t('community.rule.longest')} value={t('community.rule.days', { count: clocks.disputeDeadline / DAY })} />
          <FactRow label={t('community.rule.lists')} value={t('community.rule.sides', { riders: panel.minList, drivers: panel.minList })} />
          <FactRow label={t('community.rule.asked')} value={t('community.rule.sides', { riders: ASKED / 2, drivers: ASKED / 2 })} />
          <FactRow label={t('community.rule.seats')} value={String(panel.seats)} />
          <FactRow label={t('community.rule.mix')} value={t('community.rule.mixValue', { riders: panel.riderSeats, drivers: panel.driverSeats, lot: panel.seats - panel.riderSeats - panel.driverSeats })} />
          <FactRow label={t('community.rule.quorum')} value={t('community.rule.quorumValue', { count: panel.quorum })} />
          <FactRow label={t('community.rule.credit')} value={formatUsd(panel.reviewerCreditCents)} money />
        </View>
        <Text>{t('community.fallback', { asked: ASKED, days: clocks.disputeDeadline / DAY })}</Text>
        <View style={{ gap: space.sm }}>
          <Text variant="bodyBold">{t('community.who')}</Text>
          <Text>{t('community.whoBody', { days: panel.minAccountAgeDays, rides: panel.minCompletedRides })}</Text>
          <Text>{t('community.know')}</Text>
          <Text>{t('community.most', { open: panel.maxOpenSeats, month: panel.maxSeatsPer30Days })}</Text>
        </View>
        {practice ? <Notice title={t('community.practice')} /> : null}
      </Section>

      <Section title={t('community.limits')}>
        <List>
          {limits.map(({ id, title, body }) => (
            <View key={id} style={{ gap: space.xs, paddingVertical: space.lg }}>
              <Text variant="bodyBold">{title}</Text>
              <Text>{body}</Text>
            </View>
          ))}
        </List>
      </Section>
    </Screen>
  );
}

/** Numbered like highway exits. */
function Steps({ steps, label }: { steps: readonly string[]; label: string }) {
  const { c, textScale } = useTheme();
  const plate = 44 * Math.min(1.5, textScale);
  return (
    <View role="list" aria-label={label} style={{ gap: space.lg }}>
      {steps.map((text, i) => (
        <View key={text} role="listitem" style={{ flexDirection: 'row', gap: space.lg, alignItems: 'flex-start' }}>
          <View style={{ width: plate, height: plate, borderRadius: radius.plate, backgroundColor: c.sign, borderWidth: 2, borderColor: c.goEdge, alignItems: 'center', justifyContent: 'center' }}>
            <Text variant="place" tone="onGo" maxScale={1.5}>{String(i + 1)}</Text>
          </View>
          <Text style={{ flex: 1, paddingTop: 7 }}>{text}</Text>
        </View>
      ))}
    </View>
  );
}

function Results() {
  const { c } = useTheme();
  const t = useT('reviewer');
  const shares = useT('problem');
  const { panels, medianHours, agreedShare, outcomes, simulated } = useCommunity();
  const most = Math.max(1, ...outcomes.map((o) => o.count));
  return (
    <Section title={t('community.results')} gap={space.lg}>
      {simulated ? <Notice title={t('community.simulated')}>{t('community.simulatedBody')}</Notice> : null}
      <View>
        <FactRow label={t('community.agreed')} value={`${Math.round(agreedShare * 100)}%`} strong />
        <FactRow label={t('community.panels')} value={String(panels)} strong />
        <FactRow label={t('community.median')} value={t('community.rule.hours', { count: medianHours })} strong />
      </View>
      <View style={{ gap: space.md }}>
        <Text variant="bodyBold">{t('community.outcomes')}</Text>
        <View role="list" aria-label={t('community.outcomes')} style={{ gap: space.md }}>
          {outcomes.map(({ bps, count }) => (
            <View key={bps} role="listitem" style={{ gap: space.xs }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
                <Text variant="small" style={{ flexShrink: 1 }}>{shares(`share.${bps as 0 | 2500 | 5000 | 7500 | 10000}`)}</Text>
                <Text variant="smallBold">{String(count)}</Text>
              </View>
              <View aria-hidden style={{ height: 14, borderRadius: 7, width: count === 0 ? 4 : `${(count / most) * 100}%`, backgroundColor: count === 0 ? c.line : c.go, borderWidth: 1, borderColor: c.goEdge }} />
            </View>
          ))}
        </View>
      </View>
    </Section>
  );
}
