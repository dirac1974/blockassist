import { useState } from 'react';
import type { Ride } from '@blockassist/core';
import { minutes, useT } from '@/i18n';
import { useDriverPosition, useServices } from '@/state';
import { Button, ConfirmDialog, Screen, Text, useTheme } from '@/ui';
import { DriveMap } from './DriveMap';
import { NEAR_SECONDS } from './OnTheWay';
import { Destination, FooterNote, NeedsList, OpenMapButton, RiderLine, useSpoken, useSpokenOnce } from './parts';
import { PracticeBox } from './PracticeBox';
import { useTry } from './useTry';

export function InTrip({ ride }: { ride: Ride }) {
  const t = useT('driver');
  const words = useT('common');
  const { network, practice } = useServices();
  const { busy, error, run } = useTry();
  const largeText = useTheme().textScale >= 1.5; // then the note would push the main button off the bottom of the page
  const [asking, setAsking] = useState(false);
  const seconds = useDriverPosition(ride.id)?.etaSeconds ?? null;
  const away = words('time.minutes', { count: minutes(seconds ?? 0) });
  const name = ride.rider.firstName;
  const place = ride.dropoff.name;
  const there = seconds === 0;
  const title = there ? t('trip.there') : t('trip.title', { minutes: away });
  useSpoken(title);
  useSpokenOnce(there, title);

  const end = () => {
    setAsking(false);
    void run(() => network.act(ride.id, { type: 'end', by: 'driver' }));
  };
  return (
    <Screen
      title={title}
      map={<DriveMap ride={ride} label={there ? t('trip.mapThere', { place }) : t('trip.map', { minutes: away, place })} />}
      footer={(
        <>
          <Button label={t('trip.arrived')} loading={busy} onPress={() => ((seconds ?? 0) > NEAR_SECONDS ? setAsking(true) : end())} />
          <FooterNote error={error}>{largeText ? undefined : t('trip.stop')}</FooterNote>
        </>
      )}
    >
      <Destination place={ride.dropoff} />
      {largeText ? <Text>{t('trip.stop')}</Text> : null}
      <OpenMapButton place={ride.dropoff} />
      <RiderLine ride={ride} label={t('trip.with', { name })} />
      <NeedsList needs={ride.needs} />
      {practice && !there ? (
        <PracticeBox>
          <Text variant="small">{t('practice.carMoves')}</Text>
          <Button kind="quiet" icon="skip" label={t('practice.toDropoff')} onPress={() => practice.skipToNextDeadline(ride.id)} />
        </PracticeBox>
      ) : null}

      <ConfirmDialog
        open={asking} title={t('trip.earlyTitle')} body={t('trip.earlyBody', { minutes: away, place, name })}
        confirmLabel={t('trip.earlyYes')} cancelLabel={t('trip.earlyNo')} onConfirm={end} onClose={() => setAsking(false)}
      />
    </Screen>
  );
}
