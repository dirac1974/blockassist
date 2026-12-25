import { Redirect, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { RULES, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useDriverPosition, useRide, useServices } from '@/state';
import { PracticeBox, Screen, useTheme, type ScreenProps } from '@/ui';
import { CancelRide } from './CancelRide';
import { CancelledFooter, CancelledWords, useCancelledTitle } from './Cancelled';
import { donePath, problemPath, useDriversPage } from './gate';
import { heldOnTheWay } from './rideStatus';
import { Arrived, Coming, EndRide, Riding, Searching, useMinutesTo } from './liveParts';
import { useMapProps } from './mapProps';
import { usePlaceWords } from './places';
import { UnknownRide } from './UnknownRide';
import { useSpoken } from './useSpoken';

export default function Live() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const ride = useRide(id);
  const drivers = useDriversPage(ride);
  if (!ride) return <UnknownRide />;
  if (drivers) return <Redirect href={drivers} />;
  switch (ride.state) {
    case 'ended': case 'settled': return <Redirect href={donePath(id)} />;
    case 'safety_hold': return heldOnTheWay(ride) ? <LiveRide key={id} ride={ride} /> : <Redirect href={donePath(id)} />;
    case 'agreeing': case 'panel': return <Redirect href={problemPath(id)} />;
    default: return <LiveRide key={id} ride={ride} />;
  }
}

/** One page for the whole ride, so the map stays while the words under it change. */
function LiveRide({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const { wide } = useTheme();
  const { practice } = useServices();
  const words = usePlaceWords();
  const map = useMapProps();
  const car = useDriverPosition(ride.id);
  const left = useMinutesTo(car);
  const cancelledTitle = useCancelledTitle();
  useSpoken(ride);

  const { driver, state, pickup } = ride;
  const name = driver?.firstName ?? '';
  const dropoff = words(ride.dropoff);
  const from = words(pickup).name;
  const spot = car && driver ? { at: car.at, bearing: car.bearing, color: driver.car.colorHex } : null;
  const trip = <RideMap {...map} pickup={pickup} dropoff={dropoff} route={ride.route.points} accessibilityLabel={t('map.trip', { from, to: dropoff.name })} />;

  const locked = state === 'arrived' && ride.pinAttempts >= RULES.start.maxPinAttempts;
  let page: Pick<ScreenProps, 'title' | 'map' | 'footer'>;
  let body: ReactNode;
  switch (state) {
    case 'searching':
      page = { title: t('live.searching'), map: trip, footer: <CancelRide ride={ride} /> };
      body = <Searching ride={ride} />;
      break;
    case 'on_the_way':
      page = {
        title: left === null || left === 0 ? t('live.almost', { name }) : t('live.away', { name, count: left }),
        map: <RideMap {...map} pickup={pickup} car={spot} accessibilityLabel={t('map.coming', { place: from })} />,
        footer: <CancelRide ride={ride} />,
      };
      body = <Coming ride={ride} />;
      break;
    case 'arrived': {
      page = {
        title: locked ? t('live.locked') : t('live.here', { name }),
        // On a phone the word, the plate and the number need the whole page.
        map: wide ? <RideMap {...map} pickup={pickup} car={spot} accessibilityLabel={t('map.here', { place: from })} /> : undefined,
        footer: <CancelRide ride={ride} kind={locked ? 'primary' : 'secondary'} />,
      };
      body = <Arrived ride={ride} locked={locked} />;
      break;
    }
    case 'in_trip': case 'safety_hold':
      page = {
        title: dropoff.kind === 'home' ? t('live.ridingHome') : t('live.riding', { place: dropoff.name }),
        map: <RideMap {...map} dropoff={dropoff} route={ride.route.points} car={spot} accessibilityLabel={t('map.riding', { place: dropoff.name })} />,
        footer: left === 0 ? <EndRide ride={ride} /> : undefined,
      };
      body = <Riding ride={ride} etaSeconds={car?.etaSeconds ?? null} />;
      break;
    default:
      page = { title: cancelledTitle(ride), map: trip, footer: <CancelledFooter ride={ride} /> };
      body = <CancelledWords ride={ride} />;
  }
  return (
    <Screen {...page}>
      {body}
      {state === 'cancelled' || locked ? null : <PracticeBox onSkip={() => practice?.skipToNextDeadline(ride.id)} />}
    </Screen>
  );
}
