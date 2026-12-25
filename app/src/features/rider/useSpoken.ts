import { useEffect, useRef } from 'react';
import type { Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { useServices } from '@/state';
import { announce } from '@/ui';
import { useCancelledTitle } from './Cancelled';
import { useCarName } from './CarCheck';
import { usePlaceWords } from './places';

/** Says each change of the ride aloud for people who use a screen reader. What is on the page when it opens is read anyway. */
export function useSpoken(ride: Ride): void {
  const t = useT('rider');
  const { network } = useServices();
  const words = usePlaceWords();
  const carName = useCarName();
  const cancelledTitle = useCancelledTitle();
  const before = useRef(ride.state);

  const sentence = (): string | null => {
    const { driver, signWord } = ride;
    if (ride.state === 'cancelled') return `${cancelledTitle(ride)}. ${t('off.free')}`;
    if (!driver || !signWord) return null;
    const who = { name: driver.firstName, car: carName(driver), word: signWord };
    switch (ride.state) {
      case 'on_the_way': return t('say.found', who);
      case 'arrived': return t('say.here', { ...who, digits: [...(network.riderPin(ride.id) ?? '')].join(', ') });
      case 'in_trip': return ride.dropoff.kind === 'home' ? t('live.ridingHome') : t('say.started', { place: words(ride.dropoff).name });
      default: return null;
    }
  };

  useEffect(() => {
    if (before.current === ride.state) return;
    before.current = ride.state;
    const text = sentence();
    if (text) announce(text, { urgent: ride.state === 'arrived' || ride.state === 'cancelled' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride.state]);
}
