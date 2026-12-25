import type { ReactElement } from 'react';
import type { Ride, Role } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useTheme } from '@/ui';

/**
 * On wide windows the ride itself fills the space beside the page. Phones need that room for words.
 * Not for the driver: a problem is about a ride that is over, and then their phone no longer knows the way.
 */
export function useRideBackground(ride: Ride, role: Role): ReactElement | undefined {
  const { wide } = useTheme();
  const t = useT('problem');
  if (!wide || role === 'driver') return undefined;
  return (
    <RideMap
      accessibilityLabel={t('map.label', { from: ride.pickup.name, to: ride.dropoff.name })}
      pickup={ride.pickup}
      dropoff={ride.dropoff}
      route={ride.route.points}
      padding={{ top: 80, right: 80, bottom: 80, left: 80 }}
    />
  );
}
