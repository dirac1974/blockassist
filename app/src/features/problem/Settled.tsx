import { useRouter } from 'expo-router';
import { formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, Notice, Screen, SplitBar, Text } from '@/ui';
import { BothSides } from './BothSides';
import { nameOf, otherSide } from './sides';
import { Story } from './Story';
import { whoGaveIn } from './storyOf';
import { phoneFact } from './suggestion';
import { useRideBackground } from './useRideBackground';
import { Votes } from './Votes';

/** How a problem about money ended, who got what, and why. */
export function Settled({ ride, role }: { ride: Ride; role: Role }) {
  const router = useRouter();
  const t = useT('problem');
  const { how, refundCents, driverCents, votes } = ride.settlement!;
  const amount = formatUsd(refundCents);
  const offered = ride.problem!.offers.some((o) => o.by === 'driver');
  const map = useRideBackground(ride, role);
  const yours = role === 'rider' && refundCents === 0 ? t('result.nothing') : role === 'rider' ? t('result.panelRider', { amount }) : driverCents === 0 ? t('result.nothingDriver', { name: nameOf(ride, 'rider') }) : t('result.panelDriver', { amount: formatUsd(driverCents) });
  const words = {
    agreed: { title: t('result.agreed', { name: nameOf(ride, otherSide(role)) }), lead: refundCents === 0 ? t('result.nothing') : t('result.agreedLead', { amount }) },
    conceded: { title: whoGaveIn(ride, role, t), lead: yours },
    panel: refundCents === 0 ? { title: t('result.zero'), lead: role === 'rider' ? t('result.zeroWhy') : `${yours} ${t('result.zeroWhy')}` } : { title: t('result.panel'), lead: yours },
    fallback: { title: t('result.fallback'), lead: `${t('result.fallbackLead')} ${yours}` },
  }[how as string] ?? { title: t('result.closed'), lead: yours };
  const fact = how === 'panel' && refundCents === 0 ? phoneFact(ride, t) : null;
  const rule = ride.startedAt === null ? t('result.ruleNotStarted') : offered ? t('result.ruleOffered', { amount }) : t('result.ruleNothing');

  return (
    <Screen
      back
      title={words.title}
      lead={words.lead}
      map={map}
      footer={(
        <>
          <Button label={t('result.done')} onPress={() => router.replace('/')} />
          <Button kind="secondary" label={t('result.receipt')} onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: ride.id } })} />
        </>
      )}
    >
      <SplitBar fareCents={ride.quote.totalCents} refundCents={refundCents} viewer={role} />
      {fact ? <Text>{fact}</Text> : null}
      {how === 'fallback' ? <Notice title={rule} /> : null}
      {how === 'panel' && votes ? <Votes votes={votes} fareCents={ride.quote.totalCents} /> : null}
      {how === 'panel' || how === 'fallback' ? <Text variant="bodyBold">{t('result.final')}</Text> : null}
      <Story ride={ride} role={role} />
      <BothSides ride={ride} role={role} />
    </Screen>
  );
}
