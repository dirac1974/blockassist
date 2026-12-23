import { formatUsd, type Cents, type Ride } from '@blockassist/core';
import { useT } from '@/i18n';

export const GOING_ON: readonly Ride['state'][] = ['searching', 'on_the_way', 'arrived', 'in_trip'];

/** What the driver offers to give back, if the next answer is the rider's. */
export function driverOffer(ride: Ride): Cents | null {
  const last = ride.state === 'agreeing' ? ride.problem?.offers.at(-1) : undefined;
  return last?.by === 'driver' ? last.refundCents : null;
}

/** One short line for lists: how things stand with a ride. */
export function useRideStatus(): (ride: Ride) => string {
  const t = useT('rider');
  return (ride) => {
    const name = ride.driver?.firstName ?? '';
    switch (ride.state) {
      case 'ended': return t('status.ended');
      case 'agreeing': return driverOffer(ride) !== null ? t('status.offer', { name }) : t('status.agreeing', { name });
      case 'panel': return t('status.panel');
      case 'safety_hold': return t('status.hold');
      case 'cancelled': return t('status.cancelled');
      case 'settled': {
        const { refundCents, how } = ride.settlement!;
        if (refundCents > 0) return t('status.back', { amount: formatUsd(refundCents) });
        return how === 'auto' ? t('status.auto') : t('status.paid');
      }
      default: return t('status.now');
    }
  };
}
