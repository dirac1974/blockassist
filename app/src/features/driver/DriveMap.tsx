import { useEffect, useState } from 'react';
import type { LngLat, Ride } from '@blockassist/core';
import { useT } from '@/i18n';
import { RideMap } from '@/map/RideMap';
import { useDriverPosition, useServices } from '@/state';
import { useTheme } from '@/ui';
import { useMapPadding } from './parts';

/** The road from the car to the pickup. The ride itself only knows the road after the pickup. */
function useApproach(ride: Ride, from: LngLat | null, wanted: boolean): readonly LngLat[] | null {
  const { router } = useServices();
  const [points, setPoints] = useState<readonly LngLat[] | null>(null);
  const ready = wanted && from !== null;
  useEffect(() => {
    if (!ready) return;
    let here = true;
    router.route(from, ride.pickup.at).then((route) => { if (here) setPoints(route.points); }, () => {}); // the map also works without the line
    return () => { here = false; };
    // One line for the whole drive, from where the car was when the page opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router, ride.id, ready]);
  return wanted ? points : null;
}

export function DriveMap({ ride, label }: { ride: Ride; label: string }) {
  const t = useT('driver');
  const { wide, textScale } = useTheme();
  const padding = useMapPadding();
  const position = useDriverPosition(ride.id);
  const onTheWay = ride.state === 'on_the_way';
  const approach = useApproach(ride, position?.at ?? null, onTheWay);
  const toPickup = onTheWay || ride.state === 'arrived';
  return (
    <RideMap
      accessibilityLabel={label}
      pickup={toPickup ? ride.pickup : null}
      dropoff={toPickup ? null : textScale >= 1.5 ? { at: ride.dropoff.at, name: t('trip.mapSign') } : ride.dropoff} // a long name has no room beside Help
      route={onTheWay ? approach : toPickup ? null : ride.route.points}
      car={position ? { at: position.at, bearing: position.bearing, color: ride.driver?.car.colorHex } : null}
      interactive={wide}
      padding={padding}
      words={{ you: t('way.mapSign') }}
    />
  );
}
