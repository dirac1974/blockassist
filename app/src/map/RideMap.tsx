import { MapShell } from './MapShell';
import type { RideMapProps } from './types';

export type { RideMapProps } from './types';

// Phones: the drawn map only, for now. Street tiles need the @maplibre/maplibre-react-native package and
// a development build, which is a later step; it plugs in as `Tiles`, as RideMap.web.tsx does.
export function RideMap(props: RideMapProps) {
  return <MapShell {...props} />;
}
