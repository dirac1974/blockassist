import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useEarnings, useMe, useMoney, useNow, useServices } from '@/state';
import { Button, EmptyState, List, ListRow, Price, Screen, Section, Text, space } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';
import { noneDrawn } from '../problem/sides';
import { sortRides } from './money';
import { useRideTitle, useRoughDay } from './rideTitle';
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
    title: useRideTitle()(ride),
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
  const stage = ride.state === 'safety_hold' ? t('earnings.heldFare') : ride.state === 'panel' ? t(ride.problem?.panel?.phase === 'failed' ? `earnings.heldRule${noneDrawn(ride.problem.panel)}` : 'earnings.heldPanel') : t('earnings.heldAgree');
  return <ListRow title={title} detail={stage} value={formatUsd(ride.quote.totalCents)} to={page} />;
}

/** Only rides that had a problem have a page behind them. */
function PastRow({ ride }: { ride: Ride }) {
  const { t, title, page } = useRow(ride);
  const day = useRoughDay()(ride.endedAt ?? ride.settlement!.at, useNow());
  const { refundCents, driverCents } = ride.settlement!;
  const outcome = ride.state === 'cancelled' ? t('earnings.cancelled')
    : refundCents > 0 ? t('earnings.refunded', { amount: formatUsd(refundCents) }) : null;
  const detail = [outcome, day].filter(Boolean).join('. ');
  return <ListRow title={title} detail={detail} value={formatUsd(driverCents)} to={ride.problem ? page : undefined} />;
}
