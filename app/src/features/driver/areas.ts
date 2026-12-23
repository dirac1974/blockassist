import type { LngLat, Place } from '@blockassist/core';
import type { useT } from '@/i18n';

// Before a driver accepts, the pickup is shown only as one of these areas: the nearest one by its middle.
const AREAS = {
  'area.downtown': [-115.142, 36.171],
  'area.medical': [-115.168, 36.161],
  'area.strip': [-115.171, 36.118],
  'area.southStrip': [-115.175, 36.078],
  'area.airport': [-115.143, 36.086],
  'area.university': [-115.137, 36.118],
  'area.east': [-115.065, 36.135],
  'area.springValley': [-115.24, 36.11],
  'area.summerlin': [-115.32, 36.165],
  'area.northwest': [-115.255, 36.215],
  'area.north': [-115.12, 36.245],
  'area.southwest': [-115.255, 36.05],
  'area.south': [-115.172, 36.015],
  'area.greenValley': [-115.09, 36.025],
  'area.henderson': [-115.035, 36.06],
} as const satisfies Record<string, LngLat>;
export type AreaKey = keyof typeof AREAS;

const EAST_WEST = 0.81; // a degree of longitude is this much shorter than one of latitude at Las Vegas

export function areaOf([lng, lat]: LngLat): { key: AreaKey; middle: LngLat } {
  const away = ([x, y]: LngLat) => Math.hypot((x - lng) * EAST_WEST, y - lat);
  const [key, middle] = Object.entries(AREAS).reduce((best, next) => (away(next[1]) < away(best[1]) ? next : best));
  return { key: key as AreaKey, middle };
}

const PUBLIC: ReadonlySet<Place['kind']> = new Set(['medical', 'shop', 'airport', 'fun', 'food', 'worship']);

/** Where the ride goes, as far as a driver may know before accepting: a public place by name, a private address only by area. */
export function destinationBefore(place: Place, t: ReturnType<typeof useT<'driver'>>): { name: string; sign: { at: LngLat; name: string } } {
  if (PUBLIC.has(place.kind)) return { name: place.name, sign: place };
  const area = areaOf(place.at);
  const name = t(area.key);
  return { name, sign: { at: area.middle, name } };
}
