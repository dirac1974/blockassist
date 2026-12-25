import type { LngLat, Place } from '@blockassist/core';
import type { useT } from '@/i18n';
import { areaOf } from '../../adapters/geo/areas';

export { areaOf };

const PUBLIC: ReadonlySet<Place['kind']> = new Set(['medical', 'shop', 'airport', 'fun', 'food', 'worship']);

/** Where the ride goes, as far as a driver may know before accepting: a public place by name, a private address only by area. */
export function destinationBefore(place: Place, t: ReturnType<typeof useT<'driver'>>): { name: string; sign: { at: LngLat; name: string } } {
  if (PUBLIC.has(place.kind)) return { name: place.name, sign: place };
  const area = areaOf(place.at);
  const name = t(area.key);
  return { name, sign: { at: area.middle, name } };
}
