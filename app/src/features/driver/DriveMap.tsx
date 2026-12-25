import type { Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useDriverPosition, useWayToPickup } from '@/state';
import { useTheme } from '@/ui';
import { useMapPadding } from './parts';
import { signName } from './signName';

export function DriveMap({ ride, label }: { ride: Ride; label: string }) {
  const t = useT('driver');
  const { wide, textScale } = useTheme();
  const padding = useMapPadding();
  const position = useDriverPosition(ride.id);
  const way = useWayToPickup(ride.id);
  const toPickup = ride.state === 'on_the_way' || ride.state === 'arrived';
  return (
    <RideMap
      accessibilityLabel={label}
      pickup={toPickup ? ride.pickup : null}
      dropoff={toPickup ? null : { at: ride.dropoff.at, name: textScale >= 1.5 ? t('trip.mapSign') : signName(ride.dropoff.name) }} // no name has room beside Help at large text
      route={toPickup ? way?.points ?? null : ride.route.points}
      car={position ? { at: position.at, bearing: position.bearing, color: ride.driver?.car.colorHex } : null}
      interactive={wide}
      padding={padding}
      words={{ you: t('way.mapSign') }}
    />
  );
}
