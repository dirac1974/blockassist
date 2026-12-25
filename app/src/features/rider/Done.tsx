import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { formatUsd, RULES, type Ride } from '@blockassist/core';
import { miles, useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useExplain, useNow, useRide, useServices, type Explained } from '@/state';
import { Button, ListRow, Notice, Price, Screen, Text } from '@/ui';
import { livePath, problemPath, receiptPath, useDriversPage } from './gate';
import { CarCheck, WordAndDriver } from './CarCheck';
import { Failure } from './Failure';
import { useMapProps, useMapRoom } from './mapProps';
import { usePlaceWords } from './places';
import { heldOnTheWay, stoppedBefore } from './rideStatus';
import { UnknownRide } from './UnknownRide';
import { oneStop, useWhen } from './when';

export default function Done() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ride = useRide(id);
  const drivers = useDriversPage(ride);
  if (!ride) return <UnknownRide />;
  if (drivers) return <Redirect href={drivers} />;
  switch (ride.state) {
    case 'ended': return <Answer ride={ride} />;
    case 'settled': return ride.settlement!.refundCents > 0 ? <Redirect href={receiptPath(id)} /> : <Finished ride={ride} />;
    case 'safety_hold': return heldOnTheWay(ride) ? <Redirect href={livePath(id)} /> : <OnHold ride={ride} />;
    case 'agreeing': case 'panel': return <Redirect href={problemPath(id)} />;
    default: return <Redirect href={livePath(id)} />;
  }
}

/** How far from the place the ride ended, when that is far enough to mention. */
export const milesShort = ({ endedMetersFromDropoff: meters }: Ride): number | null =>
  (meters !== null && meters > RULES.suggestions.shortDropoffMeters ? miles(meters) : null);

function Answer({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const common = useT('common');
  const router = useRouter();
  const { network } = useServices();
  const now = useNow();
  const when = useWhen();
  const words = usePlaceWords();
  const [paying, setPaying] = useState(false);
  const [failed, setFailed] = useState<Explained | true | null>(null);
  const explain = useExplain();

  const pay = async () => {
    setPaying(true);
    setFailed(null);
    try {
      await network.act(ride.id, { type: 'all_good', by: 'rider' });
    } catch (error) {
      setFailed(explain(error) ?? true);
      setPaying(false);
    }
  };

  const roomy = useMapRoom();
  const name = ride.driver?.firstName ?? '';
  const place = words(ride.dropoff).name;
  const short = milesShort(ride);
  const byClock = ride.endedBy === 'timeout';
  return (
    <Screen
      map={roomy ? <EndMap ride={ride} /> : undefined} mapSize="small"
      title={byClock ? t('done.clock') : short !== null ? t('done.short') : t('done.title')}
      footer={(
        <>
          {failed ? <Failure title={(failed !== true && failed.title) || t('done.failed')} help={failed === true ? t('done.failedHelp') : failed.body} onClose={() => setFailed(null)} /> : null}
          <Button label={t('done.pay')} loading={paying} onPress={() => void pay()} />
          <Button kind="secondary" label={t('done.wrong')} onPress={() => router.push(problemPath(ride.id))} />
        </>
      )}
    >
      {byClock ? <Text>{t('done.clockHelp')}</Text> : short !== null ? (
        <Notice title={t('done.shortWhat', { miles: common('distance.miles', { count: short }), place })}>{t('done.shortHelp')}</Notice>
      ) : null}
      <View>
        <Text>{t('done.fare', { place })}</Text>
        <Price variant="hero" cents={ride.quote.totalCents} />
      </View>
      {ride.stateDeadlineAt ? <Text>{oneStop(t('done.auto', { name, time: when(ride.stateDeadlineAt, now) }))}</Text> : null}
      {ride.problem ? <ListRow icon="message" title={t('done.note', { name })} detail={t('done.noteSee')} to={problemPath(ride.id)} /> : null}
      <WordAndDriver ride={ride} words={t('done.with', { name })} />
    </Screen>
  );
}

function Finished({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const router = useRouter();
  const roomy = useMapRoom();
  const name = ride.driver?.firstName ?? '';
  const rider = ride.rider.firstName;
  return (
    <Screen
      map={roomy ? <EndMap ride={ride} /> : undefined} mapSize="small"
      title={rider ? t('done.thanks', { rider }) : t('done.thanksPlain')}
      footer={(
        <>
          <Button label={t('done.finish')} onPress={() => router.dismissTo('/ride')} />
          <Button kind="secondary" label={t('done.receipt')} onPress={() => router.push(receiptPath(ride.id))} />
        </>
      )}
    >
      <View role="status" aria-live="polite">
        <Text>{t(ride.settlement!.how === 'auto' ? 'done.paidAuto' : 'done.paid', { name })}</Text>
        <Price variant="hero" cents={ride.settlement!.driverCents} />
      </View>
      <WordAndDriver ride={ride} words={t('done.with', { name })} />
    </Screen>
  );
}

/** After a safety report: no payment question, and never a word about who reported when it was not this person. */
function OnHold({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const router = useRouter();
  const roomy = useMapRoom();
  const stopped = stoppedBefore(ride);
  const name = ride.driver?.firstName ?? '';
  const amount = formatUsd(ride.quote.totalCents);
  const mine = ride.held?.by === 'rider';
  return (
    <Screen
      map={roomy && !stopped ? <EndMap ride={ride} /> : undefined} mapSize="small"
      title={t(stopped ? 'held.stopped' : 'held.title')}
      footer={(
        <>
          <Button label={t('done.finish')} onPress={() => router.replace('/')} />{/* dismissTo needs two taps after the safety page was opened by its address */}
          {mine ? <Button kind="secondary" label={t('held.see')} onPress={() => router.push(problemPath(ride.id))} /> : null}
        </>
      )}
    >
      {stopped ? <Notice kind="danger" title={t('held.stoppedHelp')} /> : null}
      <Notice title={t('held.fare')}>{mine ? t('held.fareMine', { name, amount }) : t('held.fareOther', { amount })}</Notice>
      {stopped && ride.driver ? <CarCheck driver={ride.driver} /> : <WordAndDriver ride={ride} words={t('done.with', { name })} />}
    </Screen>
  );
}

function EndMap({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const map = useMapProps();
  const dropoff = usePlaceWords()(ride.dropoff);
  return <RideMap {...map} dropoff={dropoff} accessibilityLabel={t('map.end', { place: dropoff.name })} />;
}
