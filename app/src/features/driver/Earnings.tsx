import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { daysFrom, longDay, useLanguage, useT } from '@/i18n';
import { useEarnings, useMe, useMoney, useNow, useServices } from '@/state';
import { Button, EmptyState, List, ListRow, Price, Screen, Section, Text, space } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';
import { nobodyDrawn } from '../problem/sides';
import { sortRides } from './money';
import { useWhen } from './when';

const FIRST = 8;

export default function Earnings() {
  const t = useT('driver');
  const account = useT('account');
  const router = useRouter();
  const me = useMe();
  const { practice } = useServices();
  const { free } = useMoney();
  const { yoursNowCents, arrivingCents, rides } = useEarnings();
  const { arriving, held, past } = sortRides(rides);
  const [shown, setShown] = useState(FIRST);

  if (!me?.onboarded) return <SignInFirst />;
  if (arriving.length + held.length + past.length === 0) {
    return (
      <Screen title={t('earnings.title')}>
        <EmptyState title={t('earnings.emptyTitle')} body={t('earnings.emptyBody')} action={<Button label={t('earnings.emptyGo')} onPress={() => router.navigate('/drive')} />} />
        <Text>{t('earnings.whole')}</Text>
      </Screen>
    );
  }
  return (
    <Screen title={t('earnings.title')}>
      <Section title={t('earnings.now')} gap={space.xs}>
        <Price variant="hero" cents={yoursNowCents} />
        <Text>{t('earnings.nowWhere')}</Text>
        {practice ? <Text variant="small">{t('practice.money')}</Text> : null}
        <List><ListRow icon="money" title={account('balance.title')} detail={account('balance.free')} value={formatUsd(free)} to="/me/balance" /></List>
      </Section>
      <Section title={t('earnings.later')} gap={space.xs}>
        {arriving.length > 0 ? (
          <>
            <Text variant="sign">{formatUsd(arrivingCents)}</Text>
            <Text variant="small">{t('earnings.laterWhy')}</Text>
            <List>{arriving.map((ride) => <ArrivingRow key={ride.id} ride={ride} />)}</List>
          </>
        ) : <Text>{t('earnings.laterNone')}</Text>}
      </Section>
      {held.length > 0 ? (
        <Section title={t('earnings.held')} gap={space.sm}>
          <Text>{t('earnings.heldWhy')}</Text>
          <List>{held.map((ride) => <HeldRow key={ride.id} ride={ride} />)}</List>
        </Section>
      ) : null}
      {past.length > 0 ? (
        <Section title={t('earnings.past')}>
          <List>{past.slice(0, shown).map((ride) => <PastRow key={ride.id} ride={ride} />)}</List>
          {past.length > shown ? <Button kind="secondary" label={t('earnings.older')} onPress={() => setShown(shown + FIRST)} /> : null}
        </Section>
      ) : null}
      <View><Text variant="small">{t('earnings.whole')}</Text></View>
    </Screen>
  );
}

function useRow(ride: Ride) {
  const t = useT('driver');
  return {
    t,
    title: t('earnings.ride', { name: ride.rider.firstName, place: ride.dropoff.name }),
    page: { pathname: '/problem/[id]', params: { id: ride.id } } as const,
  };
}

function ArrivingRow({ ride }: { ride: Ride }) {
  const { t, title, page } = useRow(ride);
  const when = useWhen()(ride.stateDeadlineAt!, useNow());
  const note = ride.problem ? `${t(ride.problem.kind === 'lost_item' ? 'earnings.noteLost' : 'earnings.note')}. ` : '';
  return <ListRow title={title} detail={note + t('earnings.by', { when })} value={formatUsd(ride.quote.totalCents)} to={page} />;
}

function HeldRow({ ride }: { ride: Ride }) {
  const { t, title, page } = useRow(ride);
  const stage = ride.state === 'safety_hold' ? t('earnings.heldSafety') : ride.state === 'panel' ? t(nobodyDrawn(ride.problem?.panel) ? 'earnings.heldRuleNone' : ride.problem?.panel?.phase === 'failed' ? 'earnings.heldRule' : 'earnings.heldPanel') : t('earnings.heldAgree', { name: ride.rider.firstName });
  return <ListRow title={title} detail={stage} value={formatUsd(ride.quote.totalCents)} to={page} />;
}

/** Only rides that had a problem have a page behind them. */
function PastRow({ ride }: { ride: Ride }) {
  const { t, title, page } = useRow(ride);
  const { lang } = useLanguage();
  const at = ride.endedAt ?? ride.settlement!.at;
  const now = useNow();
  const when = useWhen();
  const day = daysFrom(at, now) === 0 ? when(at, now) : longDay(at, lang);
  const { refundCents, driverCents } = ride.settlement!;
  const outcome = ride.state === 'cancelled' ? t('earnings.cancelled')
    : refundCents > 0 ? t('earnings.refunded', { name: ride.rider.firstName, amount: formatUsd(refundCents) }) : null;
  const detail = [outcome, day.charAt(0).toUpperCase() + day.slice(1)].filter(Boolean).join('. ');
  return <ListRow title={title} detail={detail} value={formatUsd(driverCents)} to={ride.problem ? page : undefined} />;
}
