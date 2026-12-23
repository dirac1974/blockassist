import { useEffect, useState } from 'react';
import { Platform, Vibration, View } from 'react-native';
import { formatUsd, type Ride } from '@blockassist/core';
import { miles, minutes, useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import type { DriverDesk } from '@/ports';
import { useNow, usePracticeSpeed, useServices } from '@/state';
import { Button, Price, Screen, Text, space, useTheme } from '@/ui';
import { areaOf, destinationBefore } from './areas';
import { FooterNote, NeedsList, useMapPadding, useSpoken, useSpokenOnce } from './parts';
import { useTry } from './useTry';

type Offer = NonNullable<ReturnType<DriverDesk['currentOffer']>>;

const FIRST_LOOK = 500; // milliseconds. A tap this soon was meant for the page, or the ride, that was here before
const FULL = 60; // seconds an offer usually stays open: the length of the whole bar
const LAST = 20; // the time left is said once more here: still enough to answer
const inTens = (seconds: number) => Math.ceil(seconds / 10) * 10;

/** The one page that must be understood in a glance: what it pays, how far, where to. */
export function OfferPage({ offer, onDecline }: { offer: Offer; onDecline: () => void }) {
  const t = useT('driver');
  const words = useT('common');
  const { wide } = useTheme();
  const { driver } = useServices();
  const { busy, error, run } = useTry();
  const { ride } = offer;
  const ready = useReady();
  const area = areaOf(ride.pickup.at);
  const areaName = t(area.key);
  const to = destinationBefore(ride.dropoff, t);
  const away = words('time.minutes', { count: offer.pickupMinutes });
  const left = useSecondsLeft(offer.expiresAt);
  useSpoken(t('offer.spoken', { count: inTens(left), amount: formatUsd(ride.quote.totalCents), area: areaName, minutes: away, place: to.name }), { web: true });
  useSpokenOnce(left <= LAST, t('offer.open', { count: LAST }));
  useNudge(ride);

  const padding = useMapPadding();
  return (
    <Screen
      title={t('offer.title')}
      map={wide ? (
        <RideMap
          accessibilityLabel={t('offer.map', { area: areaName, place: to.name })}
          pickup={{ at: area.middle }} dropoff={to.sign} words={{ you: t('offer.mapSign') }} padding={padding}
        />
      ) : undefined}
      footer={(
        <>
          <TimeLeft left={left} />
          <FooterNote error={error} />
          <View style={{ gap: space.md, pointerEvents: ready ? 'auto' : 'none' }}>
            <Button label={t('offer.accept')} loading={busy} onPress={() => void run(() => driver.acceptOffer(ride.id))} />
            <Button kind="secondary" label={t('offer.decline')} onPress={() => { onDecline(); void run(() => driver.declineOffer(ride.id)); }} />
          </View>
          <Text variant="small" align="center">{t('offer.noPenalty')}</Text>
        </>
      )}
    >
      <Price variant="hero" cents={ride.quote.totalCents} />
      <View style={{ gap: space.lg }}>
        <Leg sign="you" place={areaName} detail={t('offer.pickup', { minutes: away, miles: words('distance.miles', { count: miles(offer.pickupMeters) }) })} />
        <Leg
          sign="sign" place={to.name}
          detail={t('offer.trip', { minutes: words('time.minutes', { count: minutes(ride.route.seconds) }), miles: words('distance.miles', { count: miles(ride.route.meters) }) })}
        />
      </View>
      <NeedsList needs={ride.needs} />
    </Screen>
  );
}

/** The page is new for every offer, so this counts from the moment this ride appeared. */
function useReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), FIRST_LOOK);
    return () => clearTimeout(timer);
  }, []);
  return ready;
}

/** The marker has the colour of the same sign on the map. */
function Leg({ sign, place, detail }: { sign: 'you' | 'sign'; place: string; detail: string }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: space.lg }}>
      <View aria-hidden style={{ width: 10, borderRadius: 5, backgroundColor: c[sign], borderWidth: 1.5, borderColor: sign === 'you' ? c.ink : c.goEdge }} />
      <View style={{ flex: 1 }}>
        <Text variant="placeBig">{place}</Text>
        <Text variant="lead">{detail}</Text>
      </View>
    </View>
  );
}

/** Real seconds, also when practice runs faster. */
function useSecondsLeft(until: number): number {
  const speed = usePracticeSpeed()?.speed ?? 1;
  return Math.max(0, (until - useNow()) / 1000 / speed);
}

/** In steps of ten, and no red: there is always another ride. */
function TimeLeft({ left }: { left: number }) {
  const { c } = useTheme();
  const t = useT('driver');
  return (
    <View style={{ gap: space.xs }}>
      <View aria-hidden style={{ height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: c.line, overflow: 'hidden' }}>
        <View style={{ flex: 1, width: `${Math.min(1, left / FULL) * 100}%`, backgroundColor: c.goText }} />
      </View>
      <Text variant="small">{left > 10 ? t('offer.open', { count: inTens(left) }) : t('offer.closing')}</Text>
    </View>
  );
}

/** A short buzz, so nobody has to watch the page while waiting. Browsers allow it only after a first tap. */
function useNudge(ride: Ride) {
  useEffect(() => {
    if (Platform.OS === 'web' && !navigator.userActivation?.hasBeenActive) return;
    Vibration.vibrate([0, 250, 150, 250]);
  }, [ride.id]);
}
