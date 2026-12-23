import { Linking, Platform } from 'react-native';
import type { LngLat } from '@blockassist/core';

/** Directions in whatever map app the phone uses. Sends the point only, never a name or an address. */
export function openMapApp([lng, lat]: LngLat): Promise<unknown> {
  const point = `${lat},${lng}`;
  return Linking.openURL(Platform.select({
    ios: `https://maps.apple.com/?daddr=${point}&dirflg=d`,
    android: `geo:0,0?q=${point}`,
    default: `https://www.google.com/maps/dir/?api=1&destination=${point}&travelmode=driving`,
  }));
}
