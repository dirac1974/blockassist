import type { LngLat, Place } from '@blockassist/core';
import type { Translate } from '@/i18n/dictionary';
import type { dictionaries } from '@/i18n';
import type { Account } from '@/ports';

type Words = Translate<(typeof dictionaries)['account']['en']>;

/** The middle of Las Vegas. Searches start here, so the search service learns nothing about where the person is. */
export const TOWN: LngLat = [-115.17, 36.13];

/** Roughly the area BlockAssist covers. Only decides whether starting the map at somebody's position makes sense. */
export const nearTown = ([lng, lat]: LngLat): boolean => Math.abs(lng - TOWN[0]) < 0.25 && Math.abs(lat - TOWN[1]) < 0.21;

const PRACTICE_HOME = 'practice-home';
const PINNED_HOME = 'home-pin'; // pointed to on the map, no address known

/** Home is called Home in the language of the app, also after the language changes. */
export function inWords(place: Place, t: Words): Place {
  if (place.kind !== 'home') return place;
  if (place.id === PRACTICE_HOME) return { ...place, name: t('places.practiceHome'), detail: t('places.practiceHomeDetail') };
  return { ...place, name: t('places.home'), detail: place.id === PINNED_HOME ? t('pin.name') : place.detail };
}

/** Nothing is known about a spot without an address, so it gets words of its own. */
export const describeSpot = (place: Place, t: Words): Place =>
  (place.kind === 'pin' ? { ...place, name: t('pin.name'), detail: t('pin.detail') } : place);

const address = (place: Place) => (place.kind === 'pin' ? place.name : [place.name, place.detail].filter(Boolean).join(', '));

export const asHome = (place: Place, t: Words): Place => ({ ...place, id: place.kind === 'pin' ? PINNED_HOME : 'home', kind: 'home', name: t('places.home'), detail: address(place) });

export function asSaved(place: Place, name: string, id: string): Place {
  const kind = place.kind === 'address' || place.kind === 'pin' ? 'saved' : place.kind;
  return { ...place, id, kind, name, detail: name === place.name ? place.detail : address(place) };
}

export const homeFirst = (places: readonly Place[]): Place[] => [...places.filter((p) => p.kind === 'home'), ...places.filter((p) => p.kind !== 'home')];

/** Reads the list again at the moment of saving. If it cannot be read, nothing is written over it. */
export async function changePlaces(account: Account, change: (places: Place[]) => Place[]): Promise<boolean> {
  const me = account.me();
  if (!me) return false;
  await account.update({ savedPlaces: homeFirst(change(me.savedPlaces)) });
  return true;
}
