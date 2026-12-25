import type { LngLat, Place } from '@blockassist/core';
import { inServiceArea, SERVICE_AREA } from './area';

const HOST = 'https://photon.komoot.io';

// The search only needs a rough idea of where the person is, so it gets about 1 km, not the spot.
export const searchUrl = (text: string, near: LngLat) =>
  `${HOST}/api/?${new URLSearchParams({ q: text, limit: '10', lang: 'en', bbox: SERVICE_AREA.join(','), lon: near[0].toFixed(2), lat: near[1].toFixed(2) })}`;

export const reverseUrl = (at: LngLat) =>
  `${HOST}/reverse?${new URLSearchParams({ lon: at[0].toFixed(4), lat: at[1].toFixed(4), limit: '1', radius: '0.2', lang: 'en' })}`;

const SHORT: Record<string, string> = {
  North: 'N', South: 'S', East: 'E', West: 'W',
  Street: 'St', Avenue: 'Ave', Boulevard: 'Blvd', Road: 'Rd', Drive: 'Dr', Lane: 'Ln', Parkway: 'Pkwy', Highway: 'Hwy', Court: 'Ct', Place: 'Pl',
};

// "South Decatur Boulevard" -> "S Decatur Blvd". The first and last words only: "North Street" keeps its name.
export function shortStreet(name: string): string {
  const parts = name.split(' ');
  return parts
    .map((w, i) => (i === parts.length - 1 && parts.length > 1) || (i === 0 && parts.length > 2) ? (SHORT[w] ?? w) : w)
    .join(' ');
}

interface Feature {
  geometry?: { coordinates?: unknown };
  properties?: Record<string, unknown>;
}
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function kindOf(key: string | null, value: string | null): Place['kind'] {
  const v = value ?? '';
  if (/hospital|clinic|doctors|dentist|pharmacy|chemist/.test(v) || key === 'healthcare') return 'medical';
  if (v === 'place_of_worship') return 'worship';
  if (/restaurant|cafe|fast_food|food_court|ice_cream|^bar$|^pub$/.test(v)) return 'food';
  if (key === 'aeroway') return 'airport';
  if (key === 'shop' || /marketplace|^mall$|^retail$/.test(v)) return 'shop';
  if (key === 'tourism' || key === 'leisure' || /casino|theatre|cinema|library|stadium/.test(v)) return 'fun';
  return 'address';
}

function read(feature: Feature): { place: Place; type: string | null } | null {
  const p = feature.properties ?? {};
  const c = feature.geometry?.coordinates;
  if (!Array.isArray(c) || typeof c[0] !== 'number' || typeof c[1] !== 'number') return null;
  const at: LngLat = [c[0], c[1]];
  if (!inServiceArea(at)) return null;
  const street = text(p.street);
  const number = text(p.housenumber);
  const city = text(p.city) ?? text(p.locality) ?? 'Las Vegas area';
  const address = street ? [number, shortStreet(street)].filter(Boolean).join(' ') : null;
  const name = text(p.name);
  const title = name ?? address;
  if (!title) return null;
  const elsewhere = city === 'Las Vegas' ? null : city;
  const detail = name && address ? [address, elsewhere].filter(Boolean).join(', ') : city;
  const id = `osm-${text(p.osm_type) ?? ''}${String(p.osm_id ?? at.join(','))}`;
  return { place: { id, name: title, detail, at, kind: name ? kindOf(text(p.osm_key), text(p.osm_value)) : 'address' }, type: text(p.type) };
}

const features = (answer: unknown): Feature[] => {
  const list = (answer as { features?: unknown } | null)?.features;
  if (!Array.isArray(list)) throw new Error('unexpected answer');
  return list as Feature[];
};

// Streets, districts and cities are left out: their "position" is an arbitrary point, and a car sent
// there would go to a place nobody chose.
export function readPlaces(answer: unknown): Place[] {
  return features(answer).flatMap((f) => {
    const found = read(f);
    return found && found.type === 'house' ? [found.place] : [];
  });
}

// The name of what is at a pin. The pin's own position is kept, never moved to the building's.
export function readAddress(answer: unknown, at: LngLat): Place | null {
  for (const f of features(answer)) {
    const found = read(f);
    if (!found) continue;
    if (found.type === 'street') return { id: pinId(at), kind: 'address', name: shortStreet(found.place.name), detail: found.place.detail, at };
    if (found.type === 'house') return { ...found.place, id: pinId(at), at };
  }
  return null;
}

export const pinId = (at: LngLat) => `pin-${at[0].toFixed(5)},${at[1].toFixed(5)}`;
