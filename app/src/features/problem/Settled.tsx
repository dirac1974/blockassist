import { useRouter } from 'expo-router';
import { formatUsd, type Ride, type Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { Button, Notice, Screen, SplitBar, Text } from '@/ui';
import { BothSides } from './BothSides';
import { DangerRow } from './DangerRow';
import { nameOf, noneDrawn, otherSide } from './sides';
import { Story } from './Story';
import { ruleOf, whoGaveIn } from './storyOf';
import { phoneFact } from './suggestion';
import { MoneyButton } from './MoneyButton';
import { useRideBackground } from './useRideBackground';
import { Votes } from './Votes';

/** How a problem about money ended, who got what, and why. */
export function Settled({ ride, role }: { ride: Ride; role: Role }) {
  const router = useRouter();
  const t = useT('problem');
  const { how, refundCents, driverCents, votes } = ride.settlement!;
  const amount = formatUsd(refundCents);
  const map = useRideBackground(ride, role);
  const yours = role === 'rider' && refundCents === 0 ? t('result.nothing') : role === 'rider' ? t('result.panelRider', { amount }) : driverCents === 0 ? t('result.nothingDriver', { name: nameOf(ride, 'rider', t) }) : t('result.panelDriver', { amount: formatUsd(driverCents) });
  const words = {
    agreed: { title: t('result.agreed', { name: nameOf(ride, otherSide(role), t) }), lead: refundCents === 0 ? t('result.nothing') : t('result.agreedLead', { amount }) },
    conceded: { title: whoGaveIn(ride, role, t), lead: yours },
    panel: refundCents === 0 ? { title: t('result.zero'), lead: role === 'rider' ? t('result.zeroWhy') : `${yours} ${t('result.zeroWhy')}` } : { title: t('result.panel'), lead: yours },
    fallback: { title: t('result.fallback'), lead: `${t(({ '': 'result.fallbackLead', None: 'result.fallbackNone', NoOthers: 'result.fallbackNoOthers' } as const)[noneDrawn(ride.problem?.panel)])} ${yours}` },
  }[how as string] ?? { title: t('result.closed'), lead: yours };
  const fact = how === 'panel' && refundCents === 0 ? phoneFact(ride, t) : null;

  return (
    <Screen
      back
      title={words.title}
      lead={words.lead}
      map={map}
      footer={(
        <>
          <Button label={t('result.done')} onPress={() => router.replace('/')} />
          <MoneyButton ride={ride} role={role} kind="secondary" />
        </>
      )}
    >
      <SplitBar fareCents={ride.quote.totalCents} refundCents={refundCents} viewer={role} />
      {fact ? <Text>{fact}</Text> : null}
      {how === 'fallback' ? <Notice title={ruleOf(ride, t)} /> : null}
      {how === 'panel' && votes ? <Votes votes={votes} fareCents={ride.quote.totalCents} /> : null}
      {how === 'panel' || how === 'fallback' ? <Text variant="bodyBold">{t('result.final')}</Text> : null}
      <Story ride={ride} role={role} />
      <BothSides ride={ride} role={role} />
      <DangerRow rideId={ride.id} />
    </Screen>
  );
}
