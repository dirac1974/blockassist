import { useMemo } from 'react';
import type { LngLat, Place } from '@blockassist/core';
import { useT } from '@/i18n';
import { keepInArea } from '@/map/camera';

const DOOR = 60; // meters: closer than this is the same place

const M_PER_DEGREE = 111_320;
/** Flat-earth distance: exact enough inside one city. */
export function metersBetween(a: LngLat, b: LngLat): number {
  const x = (b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(x, b[1] - a[1]) * M_PER_DEGREE;
}
export const samePlace = (a: Pick<Place, 'at'>, b: Pick<Place, 'at'>): boolean => metersBetween(a.at, b.at) < DOOR;

/** The map cannot leave the area we serve, so a point it would move is outside. */
export function insideArea(at: LngLat): boolean {
  const { center } = keepInArea({ center: at, zoom: 12 });
  return center[0] === at[0] && center[1] === at[1];
}

/** Names that belong to the app, not to the city, in the reader's language. */
export function usePlaceWords(): <P extends Pick<Place, 'id' | 'kind' | 'name' | 'detail'>>(place: P) => P {
  const t = useT('rider');
  return useMemo(() => (place) => {
    if (place.kind === 'home') return { ...place, name: t('place.home'), detail: place.id === 'practice-home' ? t('place.practiceHome') : place.detail };
    if (place.kind === 'pin') return { ...place, name: t('place.pin'), detail: t('place.pinDetail') };
    return place;
  }, [t]);
}

const SHORT_LIST = 5;
const EVERYDAY: Place['kind'][] = ['medical', 'shop', 'airport'];

/** Saved places first, then where this person has been, then one place of each everyday kind close to home. */
export function shortList(input: { saved: readonly Place[]; been: readonly Place[]; known: readonly Place[]; near: LngLat }): Place[] {
  const { saved, been, known, near } = input;
  const nearest = (kind: Place['kind']) => known.filter((p) => p.kind === kind)
    .reduce<Place | null>((best, p) => (best && metersBetween(best.at, near) <= metersBetween(p.at, near) ? best : p), null);
  const list = saved.filter((p) => p.kind !== 'home');
  const taken = [...saved];
  for (const place of [...been, ...EVERYDAY.map(nearest)]) {
    if (list.length >= SHORT_LIST) break;
    if (!place || place.kind === 'pin' || taken.some((p) => samePlace(p, place))) continue;
    list.push(place);
    taken.push(place);
  }
  return list;
}

const TOWN: LngLat = [-115.17, 36.13];
/** Where to look first: around home, or the middle of town. Never shown to anybody as their position. */
export const lookAround = (saved: readonly Place[] | undefined): LngLat => saved?.find((p) => p.kind === 'home')?.at ?? TOWN;
