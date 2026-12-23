import { Redirect, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { useActiveRide, useDriverOnline, useLastDrive, useMe, useOffer, useServices } from '@/state';
import { Button, Screen, Text } from '@/ui';
import { AtPickup } from './AtPickup';
import { InTrip } from './InTrip';
import { OfferPage } from './OfferPage';
import { Offline } from './Offline';
import { OnTheWay } from './OnTheWay';
import { RideOver } from './RideOver';
import { Waiting } from './Waiting';

/** One page, one state, one thing to do. The state comes from the ride itself, so a reload shows the same page again. */
export default function Drive() {
  const t = useT('driver');
  const router = useRouter();
  const { account, driver } = useServices();
  const me = useMe();
  const active = useActiveRide('driver');
  const over = useLastDrive();
  const ownRide = useActiveRide('rider');
  const offer = useOffer();
  const online = useDriverOnline();
  const { after, declined } = useAfterOffer(offer?.ride.id ?? null, online);

  if (!me?.onboarded) return <Redirect href="/welcome" />;
  if (active?.state === 'on_the_way') return <OnTheWay key={active.id} ride={active} />;
  if (active?.state === 'arrived') return <AtPickup key={active.id} ride={active} />;
  if (active?.state === 'in_trip') return <InTrip key={active.id} ride={active} />;
  if (over) return <RideOver key={over.id} ride={over} onLeave={() => driver.markSeen(over.id)} />;
  if (ownRide) {
    const see = () => router.push({ pathname: '/ride/live/[id]', params: { id: ownRide.id } });
    return <Screen title={t('busy.title')} footer={<Button label={t('busy.see')} onPress={see} />}><Text variant="lead">{t('busy.body')}</Text></Screen>;
  }
  if (me.mode === 'rider') {
    const drive = () => void account.update({ mode: 'driver' });
    return <Screen title={t('rider.title')} footer={<Button label={t('rider.switch')} onPress={drive} />}><Text variant="lead">{t('rider.body')}</Text></Screen>;
  }
  if (offer) return <OfferPage key={offer.ride.id} offer={offer} onDecline={declined} />;
  return online ? <Waiting after={after} /> : <Offline />;
}

/** Remembers how the last offer went, to say so on the waiting page. */
function useAfterOffer(offerId: string | null, online: boolean) {
  const [after, setAfter] = useState<'declined' | 'missed' | null>(null);
  const before = useRef<string | null>(null);
  const said = useRef(false);
  useEffect(() => {
    if (before.current && !offerId) setAfter(said.current ? 'declined' : 'missed');
    if (offerId || !online) setAfter(null);
    said.current = false;
    before.current = offerId;
  }, [offerId, online]);
  return { after, declined: () => { said.current = true; } };
}
