import type { Place } from '@blockassist/core';
import type { Places } from '../../ports';
import { inServiceArea } from './area';
import { distanceMeters } from './geometry';
import { matchPlaces, words } from './match';
import { pinId, readAddress, readPlaces, reverseUrl, searchUrl } from './photon';
import { FAMILIAR_PLACES } from './places.data';
import { createBreaker, createCache, type GetJson } from './remote';

const MIN_LETTERS = 3;
const DEBOUNCE = 400;
const TIMEOUT = 4000;
const MOST = 8;
const AT_THE_DOOR = 60; // meters: a pin this close to a familiar place is that place

// There are more of these around town than the bundled list knows, so always look for the rest.
const CHAIN = /^(costco|trader joes|whole foods|omelet house|blueberry hill|tacos el gordo)/;
const isChain = (p: Place) => CHAIN.test(p.name.toLowerCase().replace("'", ''));

const samePlace = (a: Place, b: Place) =>
  distanceMeters(a.at, b.at) < 250 && (a.detail === b.detail || words(b.name).some((w) => w.length > 3 && words(a.name).includes(w)));

export function createPlaces({ getJson, remote }: { getJson: GetJson; remote: boolean }): Places {
  const found = createCache<Place[]>(60);
  const described = createCache<Place>(60);
  const breaker = createBreaker();
  let latest: AbortController | null = null;

  return {
    suggestions: () => [...FAMILIAR_PLACES],
    inServiceArea,

    // A newer search cancels an older one. The older promise still resolves, with bundled places only,
    // so a screen must ignore answers to text it no longer shows.
    async search(text, near) {
      latest?.abort();
      const mine = (latest = new AbortController());
      const matches = matchPlaces(text, near);
      const known = matches.map((m) => m.place).slice(0, MOST);
      const bundled = { places: known, source: 'bundled' as const };

      // A familiar place typed by name needs no request at all: faster, and nobody else learns of it.
      const sure = matches.some((m) => m.byName) && !matches.some((m) => m.byName && isChain(m.place));
      const key = words(text).join(' ');
      if (!remote || sure || key.replace(/ /g, '').length < MIN_LETTERS) return bundled;

      const merge = (live: Place[]) => {
        const places = [...known];
        for (const p of live) if (!places.some((q) => samePlace(p, q))) places.push(p);
        return { places: places.slice(0, MOST), source: 'live' as const };
      };
      const cached = found.get(key);
      if (cached) return merge(cached);

      await new Promise((resolve) => setTimeout(resolve, DEBOUNCE));
      if (mine.signal.aborted || !breaker.open()) return bundled;
      try {
        const live = readPlaces(await getJson(searchUrl(text.trim(), near), TIMEOUT, mine.signal));
        breaker.worked();
        found.set(key, live);
        return merge(live);
      } catch {
        if (!mine.signal.aborted) breaker.failed();
        return bundled;
      }
    },

    async describe(at) {
      const pin: Place = { id: pinId(at), kind: 'pin', name: 'Pin on the map', detail: 'Las Vegas area', at };
      if (!inServiceArea(at)) return { ...pin, detail: 'Outside the Las Vegas area' };
      const [closest] = FAMILIAR_PLACES.map((p) => ({ p, away: distanceMeters(p.at, at) })).sort((a, b) => a.away - b.away);
      if (closest && closest.away <= AT_THE_DOOR) return { ...closest.p, id: pin.id, at };
      const cached = described.get(pin.id);
      if (cached) return cached;
      if (!remote || !breaker.open()) return pin;
      try {
        const place = readAddress(await getJson(reverseUrl(at), TIMEOUT), at);
        breaker.worked();
        if (place) described.set(pin.id, place);
        return place ?? pin;
      } catch {
        breaker.failed();
        return pin;
      }
    },
  };
}

