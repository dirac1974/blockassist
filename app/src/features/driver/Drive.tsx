import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useT } from '@/i18n';
import { useActiveRide, useDriverOnline, useLastDrive, useMe, useOffer, useServices } from '@/state';
import { Button, Screen, Text } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';
import { AtPickup } from './AtPickup';
import { Erased } from './Erased';
import { InTrip } from './InTrip';
import { OfferPage } from './OfferPage';
import { Offline } from './Offline';
import { OnTheWay } from './OnTheWay';
import { FooterNote } from './parts';
import { RideOver } from './RideOver';
import { Waiting } from './Waiting';
import { inTheCar, isErased } from './underWay';
import { useTry } from './useTry';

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
  const { busy, error, run } = useTry();
  const { after, declined } = useAfterOffer(offer?.ride.id ?? null, online);

  if (!me?.onboarded) return <SignInFirst />;
  if (active && isErased(active) && active.state !== 'arrived') return <Erased key={active.id} ride={active} />; // at the pickup, the word and the number still work
  if (active?.state === 'on_the_way') return <OnTheWay key={active.id} ride={active} />;
  if (active?.state === 'arrived') return <AtPickup key={active.id} ride={active} />;
  if (active && inTheCar(active)) return <InTrip key={active.id} ride={active} />;
  if (over) return <RideOver key={over.id} ride={over} onLeave={() => driver.markSeen(over.id)} />;
  if (ownRide) {
    const see = () => router.push({ pathname: '/ride/live/[id]', params: { id: ownRide.id } });
    return <Screen title={t('busy.title')} footer={<Button label={t('busy.see')} onPress={see} />}><Text variant="lead">{t('busy.body')}</Text></Screen>;
  }
  if (me.mode === 'rider') {
    const drive = <Button label={t('rider.switch')} loading={busy} onPress={() => void run(() => account.update({ mode: 'driver' }))} />;
    return <Screen title={t('rider.title')} footer={<><FooterNote error={error} />{drive}</>}><Text variant="lead">{t('rider.body')}</Text></Screen>;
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
