import { useState } from 'react';
import type { Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { Button, ConfirmDialog, Screen, Text } from '@/ui';
import { FooterNote, useSpoken } from './parts';
import { inTheCar } from './underWay';
import { useTry } from './useTry';

/**
 * This phone took the ride for over and erased who the rider is and both addresses, but the ride goes on. It can happen if
 * the phone's clock was wrong. Nothing can bring them back, so the page says so and offers the one thing left to do.
 */
export function Erased({ ride }: { ride: Ride }) {
  const t = useT('driver');
  const { network } = useServices();
  const { busy, error, run } = useTry();
  const [asking, setAsking] = useState(false);
  const driving = inTheCar(ride);
  const title = t(driving ? 'erased.tripTitle' : 'erased.title');
  useSpoken(title);
  const act = (type: 'cancel' | 'end') => {
    setAsking(false);
    void run(() => network.act(ride.id, { type, by: 'driver' }));
  };
  return (
    <Screen
      title={title}
      footer={(
        <>
          <FooterNote error={error} />
          <Button label={t(driving ? 'trip.arrived' : 'erased.giveUp')} loading={busy} onPress={() => (driving ? act('end') : setAsking(true))} />
        </>
      )}
    >
      <Text variant="lead">{t(driving ? 'erased.tripBody' : 'erased.body')}</Text>
      <Text>{t('erased.why')}</Text>
      <ConfirmDialog
        open={asking} danger title={t('way.cancelTitle')} body={t('cancelled.byMeBody')}
        confirmLabel={t('way.cancelYes')} cancelLabel={t('way.cancelNo')} onConfirm={() => act('cancel')} onClose={() => setAsking(false)}
      />
    </Screen>
  );
}
