import type { LngLat } from '@blockassist/core';
import { FAMILIAR_PLACES } from './places.data';

// Fifteen parts of the city, each many thousand homes large. Where somebody is picked up is shown only as one of them
// before a driver accepts and after the ride: the one whose middle is nearest.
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

function nearest<T>(all: readonly T[], spotOf: (one: T) => LngLat, [lng, lat]: LngLat): T {
  const away = (one: T) => { const [x, y] = spotOf(one); return Math.hypot((x - lng) * EAST_WEST, y - lat); };
  return all.reduce((best, next) => (away(next) < away(best) ? next : best));
}

export function areaOf(at: LngLat): { key: AreaKey; middle: LngLat } {
  const [key, middle] = nearest(Object.entries(AREAS), ([, spot]) => spot, at);
  return { key: key as AreaKey, middle };
}

/** A public place that says no more than the area does: the same one for every spot in it. */
export const publicSpotNear = (at: LngLat): LngLat => nearest(FAMILIAR_PLACES, (place) => place.at, areaOf(at).middle).at;
