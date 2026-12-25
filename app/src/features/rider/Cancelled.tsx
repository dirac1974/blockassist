import { useRouter } from 'expo-router';
import { formatUsd, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useMe } from '@/state';
import { Button, Text } from '@/ui';
import { sameTrip } from './draft';

type Why = 'you' | 'driver' | 'waited' | 'nobody' | 'clock';
export function whyCancelled(ride: Ride): Why {
  if (ride.cancelledBy === 'rider') return 'you';
  if (ride.cancelledBy === 'driver') return ride.arrivedAt ? 'waited' : 'driver'; // at the pickup, drivers may leave only after a wait
  return ride.driver ? 'clock' : 'nobody';
}

export function useCancelledTitle(): (ride: Ride) => string {
  const t = useT('rider');
  return (ride) => t(`off.${whyCancelled(ride)}`, { name: ride.driver?.firstName ?? '' });
}

export function CancelledWords({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const why = whyCancelled(ride);
  return (
    <>
      <Text variant="heading">{t('off.free')}</Text>
      <Text>{t('off.back', { amount: formatUsd(ride.quote.totalCents) })}</Text>
      {why === 'you' ? null : <Text>{t(`off.${why}Help`)}</Text>}
    </>
  );
}

export function CancelledFooter({ ride }: { ride: Ride }) {
  const t = useT('rider');
  const router = useRouter();
  const me = useMe();
  return (
    <>
      <Button label={t('off.again')} onPress={() => { sameTrip(me, ride.dropoff, ride.pickup); router.replace('/ride/price'); }} />
      <Button kind="secondary" label={t('off.start')} onPress={() => router.dismissTo('/ride')} />
    </>
  );
}
