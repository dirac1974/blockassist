import { useState } from 'react';
import type { Ride } from '@blockassist/core';
import { clock, minutes, useLanguage, useT } from '@/i18n';
import { useDriverPosition, useServices } from '@/state';
import { Button, ConfirmDialog, Screen, Text, useTheme } from '@/ui';
import { DriveMap } from './DriveMap';
import { Destination, FooterNote, NeedsList, OpenMapButton, RiderLine, useSpoken, useSpokenOnce } from './parts';
import { PracticeBox } from './PracticeBox';
import { useTry } from './useTry';

/** Closer than this the map may simply be wrong, so nobody is asked "are you sure". */
export const NEAR_SECONDS = 30;

export function OnTheWay({ ride }: { ride: Ride }) {
  const t = useT('driver');
  const words = useT('common');
  const { lang } = useLanguage();
  const { network, practice } = useServices();
  const { busy, error, run } = useTry();
  const largeText = useTheme().textScale >= 1.5; // then the note would push the main button off the bottom of the page
  const [asking, setAsking] = useState<'far' | 'cancel' | null>(null);
  const seconds = useDriverPosition(ride.id)?.etaSeconds ?? null;
  const away = words('time.minutes', { count: minutes(seconds ?? 0) });
  const name = ride.rider.firstName;
  const there = seconds === 0;
  const title = there ? t('way.there') : t('way.title', { minutes: away, name });
  useSpoken(title);
  useSpokenOnce(there, title);

  const act = (type: 'driver_arrives' | 'cancel') => {
    setAsking(null);
    void run(() => network.act(ride.id, { type, by: 'driver' }));
  };
  return (
    <Screen
      title={title}
      map={<DriveMap ride={ride} label={there ? t('way.mapThere', { place: ride.pickup.name }) : t('way.map', { minutes: away, place: ride.pickup.name })} />}
      footer={(
        <>
          <Button label={t('way.here')} loading={busy} onPress={() => ((seconds ?? 0) > NEAR_SECONDS ? setAsking('far') : act('driver_arrives'))} />
          <FooterNote error={error}>{largeText ? undefined : t('way.park')}</FooterNote>
        </>
      )}
    >
      <Destination place={ride.pickup} />
      {largeText ? <Text>{t('way.park')}</Text> : null}
      <OpenMapButton place={ride.pickup} />
      <RiderLine ride={ride} label={ride.promisedPickupAt ? t('way.told', { name, time: clock(ride.promisedPickupAt, lang) }) : undefined} />
      <NeedsList needs={ride.needs} />
      {practice && !there ? (
        <PracticeBox>
          <Text variant="small">{t('practice.carMoves')}</Text>
          <Button kind="quiet" icon="skip" label={t('practice.toPickup')} onPress={() => practice.skipToNextDeadline(ride.id)} />
        </PracticeBox>
      ) : null}
      <Button kind="quiet" label={t('way.cannot')} onPress={() => setAsking('cancel')} />

      <ConfirmDialog
        open={asking === 'far'} title={t('way.farTitle')} body={t('way.farBody', { minutes: away, name })}
        confirmLabel={t('way.farYes')} cancelLabel={t('way.farNo')} onConfirm={() => act('driver_arrives')} onClose={() => setAsking(null)}
      />
      <ConfirmDialog
        open={asking === 'cancel'} danger title={t('way.cancelTitle')} body={t('way.cancelBody', { name })}
        confirmLabel={t('way.cancelYes')} cancelLabel={t('way.cancelNo')} onConfirm={() => act('cancel')} onClose={() => setAsking(null)}
      />
    </Screen>
  );
}
