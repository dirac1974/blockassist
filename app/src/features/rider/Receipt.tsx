import { Redirect, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { clock, longDay, miles, useLanguage, useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useNow, useRide } from '@/state';
import { FactRow, ListRow, MatchSign, Notice, Screen, Section, SplitBar, Text, Timeline, type TimelineStep } from '@/ui';
import { milesShort } from './Done';
import { livePath, problemPath, useDriversPage } from './gate';
import { useMapProps, useMapRoom } from './mapProps';
import { usePlaceWords } from './places';
import { FareLines } from './PriceLines';
import { goingOn } from './rideStatus';
import { useSettled } from './settled';
import { UnknownRide } from './UnknownRide';
import { capital } from './when';

export default function Receipt() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ride = useRide(id);
  const drivers = useDriversPage(ride);
  if (!ride) return <UnknownRide />;
  if (drivers) return <Redirect href={drivers} />;
  return goingOn(ride) ? <Redirect href={livePath(id)} /> : <ReceiptOf ride={ride} />;
}

function ReceiptOf({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const { lang } = useLanguage();
  const words = usePlaceWords();
  const map = useMapProps();
  const roomy = useMapRoom();
  const now = useNow();
  const settled = useSettled()(ride, now);
  const steps = useSteps()(ride);
  const { settlement } = ride;
  const [from, dropoff] = [words(ride.pickup), words(ride.dropoff)];
  const refund = settlement && settlement.how !== 'cancelled' ? settlement.refundCents : 0;
  return (
    <Screen
      back={{ to: '/rides' }} title={t('receipt.title')} lead={capital(longDay(ride.bookedAt, lang))}
      map={roomy ? <RideMap {...map} pickup={ride.pickup} dropoff={dropoff} route={ride.route.points} accessibilityLabel={t('map.trip', { from: from.name, to: dropoff.name })} /> : undefined}
    >
      <Notice title={settled.title}>{settled.why}</Notice>
      {ride.signWord ? <MatchSign size="inline" word={ride.signWord} label={t('receipt.word', { word: ride.signWord })} /> : null}
      <Section title={t('receipt.times')}><Timeline label={t('receipt.times')} steps={steps} /></Section>
      {settlement?.how === 'cancelled' ? null : <Section title={t('receipt.price')} gap={0}><FareLines quote={ride.quote} /></Section>}
      {refund > 0 && settlement ? (
        <Section title={t('receipt.settled')}>
          <SplitBar fareCents={ride.quote.totalCents} refundCents={refund} viewer="rider" />
          <View><FactRow label={t('receipt.paid')} value={formatUsd(settlement.driverCents)} money strong /></View>
        </Section>
      ) : null}
      {ride.problem ? <ListRow icon="message" title={t('receipt.follow')} to={problemPath(ride.id)} />
        : ride.state === 'ended' ? <ListRow icon="flag" title={t('receipt.report')} to={problemPath(ride.id)} />
          : !settlement || settlement.how === 'cancelled' ? null : <Text variant="small" tone="soft">{t('receipt.closed')}</Text>}
    </Screen>
  );
}

function useSteps(): (ride: Ride) => TimelineStep[] {
  const t = useT('rider');
  const common = useT('common');
  const { lang } = useLanguage();
  const words = usePlaceWords();
  return (ride) => {
    const [from, to] = [words(ride.pickup).name, words(ride.dropoff).name];
    const short = milesShort(ride);
    const cancelledAt = ride.settlement?.how === 'cancelled' ? ride.settlement.at : null;
    const all: [number | null, string][] = [
      [ride.bookedAt, t('receipt.booked')],
      [ride.arrivedAt, t('receipt.reached', { name: ride.driver?.firstName ?? '' })],
      [ride.startedAt, t('receipt.pickedUp', { place: from })],
      [ride.endedAt, short === null ? t('receipt.dropped', { place: to }) : t('receipt.ended', { miles: common('distance.miles', { count: short }), place: to })],
      [cancelledAt, t('receipt.cancelled')],
    ];
    return all.flatMap(([at, title]) => (at === null ? [] : [{ title, when: clock(at, lang), state: 'done' as const }]));
  };
}
