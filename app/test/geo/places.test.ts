import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inServiceArea, LAS_VEGAS } from '../../src/adapters/geo/area';
import { edits, matchPlaces } from '../../src/adapters/geo/match';
import { readPlaces, searchUrl, shortStreet } from '../../src/adapters/geo/photon';
import { createPlaces } from '../../src/adapters/geo/places';
import { FAMILIAR_PLACES, LANDMARKS, PRACTICE_HOME } from '../../src/adapters/geo/places.data';
import type { GetJson } from '../../src/adapters/geo/remote';

const feature = (over: Record<string, unknown> = {}, at = [-115.21, 36.2]) => ({
  geometry: { coordinates: at },
  properties: { osm_type: 'N', osm_id: 7, osm_key: 'amenity', osm_value: 'pharmacy', type: 'house', name: 'Corner Pharmacy', housenumber: '12', street: 'West Sahara Avenue', city: 'Las Vegas', ...over },
});
const names = (text: string) => matchPlaces(text, LAS_VEGAS).map((m) => m.place.name);

describe('bundled places', () => {
  it('has 40 or more distinct places inside the service area, over many kinds', () => {
    expect(FAMILIAR_PLACES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(FAMILIAR_PLACES.map((p) => p.id)).size).toBe(FAMILIAR_PLACES.length);
    expect(new Set(FAMILIAR_PLACES.map((p) => p.kind)).size).toBeGreaterThanOrEqual(7);
    for (const p of [...FAMILIAR_PLACES, PRACTICE_HOME]) expect(inServiceArea(p.at), p.id).toBe(true);
    expect(FAMILIAR_PLACES.some((p) => p.kind === 'home')).toBe(false);
    expect(PRACTICE_HOME.detail).toContain('practice');
    expect(LANDMARKS.length).toBe(15);
  });
});

describe('the service area', () => {
  it('is the exact one behind the port, up to its edges', () => {
    const { inServiceArea: covers } = createPlaces({ getJson: () => Promise.reject(new Error('unused')), remote: false });
    for (const at of [[-115.399, 36.13], [-114.921, 36.13], [-115.17, 35.941], [-115.17, 36.339]] as const) expect(covers(at), String(at)).toBe(true);
    for (const at of [[-115.401, 36.13], [-114.919, 36.13], [-115.17, 35.939], [-115.17, 36.341], [-119.8, 39.5]] as const) expect(covers(at), String(at)).toBe(false);
  });
});

describe('bundled search', () => {
  it.each([
    ['sunrise', 'Sunrise Hospital'], ['sunrize hospitl', 'Sunrise Hospital'], ['súnrise', 'Sunrise Hospital'], ['UMC', 'University Medical Center'],
    ['mountain view', 'MountainView Hospital'], ['belagio', 'Bellagio'], ['bellaigo', 'Bellagio'], ['trader joes', "Trader Joe's, Washington Avenue"],
    ['saint anne', 'St. Anne Catholic Church'], ['4300 meadows', 'Meadows Mall'], ['mosque', 'Islamic Information Center'], ['the sphere', 'Sphere'],
    ['aeropuerto', 'Airport, Terminal 1'], ['mccarran', 'Airport, Terminal 1'], ['sinagoga', 'Temple Beth Sholom'], ['Allegient stadium', 'Allegiant Stadium'],
  ])('%s finds %s first', (typed, name) => { expect(names(typed)[0]).toBe(name); });

  it('needs every word to fit', () => {
    expect(names('costco henderson')).toEqual([]);
    expect(names('zzzz')).toEqual([]);
    expect(names('  ')).toEqual([]);
  });

  it('does not take "home" for a misspelled hotel', () => {
    expect(names('home')).toEqual([]);
    expect(names('casa')).toEqual([]);
    expect(names('hotl').length).toBeGreaterThan(0); // small mistakes still match
  });
  it('puts the nearer of two equal matches first', () => {
    expect(matchPlaces('costco', [-115.33, 36.16])[0]!.place.id).toBe('costco-pavilion');
    expect(matchPlaces('costco', [-115.26, 36.06])[0]!.place.id).toBe('costco-buffalo');
  });

  it('counts swapped letters as one mistake', () => {
    expect(edits('ab', 'ba', 2)).toBe(1);
    expect(edits('abcdef', 'x', 2)).toBe(3);
  });
});

describe('places adapter', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const setup = (getJson: GetJson, remote = true) => createPlaces({ getJson, remote });
  const answering = (...features: unknown[]) => vi.fn<GetJson>(async () => ({ features }));

  it('asks nobody for familiar names, short text, or when remote is off', async () => {
    const get = answering(feature());
    expect(await setup(get).search('sunrise hosp', LAS_VEGAS)).toMatchObject({ source: 'bundled', places: [{ id: 'sunrise-hospital' }] });
    expect((await setup(get).search('zq', LAS_VEGAS)).places).toEqual([]);
    expect((await setup(get, false).search('corner pharmacy', LAS_VEGAS)).source).toBe('bundled');
    expect((await setup(get, false).describe([-115.21, 36.2])).kind).toBe('pin');
    expect(get).not.toHaveBeenCalled();
  });

  it('waits 400 ms, then merges and caches live results', async () => {
    const get = answering(feature());
    const places = setup(get);
    const search = places.search('corner pharmacy', LAS_VEGAS);
    await vi.advanceTimersByTimeAsync(399);
    expect(get).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await search).toEqual({ source: 'live', places: [{ id: 'osm-N7', name: 'Corner Pharmacy', detail: '12 W Sahara Ave', at: [-115.21, 36.2], kind: 'medical' }] });
    expect(get.mock.calls[0]![1]).toBe(4000);
    expect((await places.search('Corner  Pharmacy', LAS_VEGAS)).source).toBe('live');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('only the last of several quick searches is sent, and a running one is aborted', async () => {
    const signals: AbortSignal[] = [];
    const get = vi.fn<GetJson>((_url, _ms, signal) => new Promise((_, reject) => { signals.push(signal!); signal!.addEventListener('abort', () => reject(new Error('aborted'))); }));
    const places = setup(get);
    const first = places.search('corn', LAS_VEGAS);
    await vi.advanceTimersByTimeAsync(200);
    const second = places.search('corner', LAS_VEGAS);
    await vi.advanceTimersByTimeAsync(450);
    expect(get).toHaveBeenCalledTimes(1);
    void places.search('corner p', LAS_VEGAS);
    expect(signals[0]!.aborted).toBe(true);
    expect((await first).source).toBe('bundled');
    expect((await second).source).toBe('bundled');
  });

  it('falls back silently, and stops asking for a minute after three failures', async () => {
    const get = vi.fn<GetJson>(async () => { throw new Error('down'); });
    const places = setup(get);
    for (const text of ['corner one', 'corner two', 'corner six', 'corner ten']) {
      const search = places.search(text, LAS_VEGAS);
      await vi.advanceTimersByTimeAsync(400);
      expect((await search).source).toBe('bundled');
    }
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('always looks for more branches of a chain', async () => {
    const get = answering(feature({ name: 'Costco', osm_key: 'shop', osm_value: 'wholesale', housenumber: '791', street: 'Marks Street', city: 'Henderson', osm_id: 9 }, [-115.038, 36.0698]));
    const search = setup(get).search('costco', LAS_VEGAS);
    await vi.advanceTimersByTimeAsync(400);
    expect((await search).places.map((p) => p.detail)).toContain('791 Marks St, Henderson');
  });

  it('tells the search only roughly where the person is', () => {
    const url = new URL(searchUrl('a b', [-115.208271, 36.151729]));
    expect(url.searchParams.get('lon')).toBe('-115.21');
    expect(url.searchParams.get('lat')).toBe('36.15');
    expect(url.searchParams.get('bbox')).toBe('-115.4,35.94,-114.92,36.34');
  });

  it('drops streets, cities and anything outside the area, because their position is a guess', () => {
    expect(readPlaces({ features: [feature({ type: 'street' }), feature({ type: 'city' }), feature({}, [-118, 34]), feature({}, ['x', 1] as never)] })).toEqual([]);
    expect(() => readPlaces({ message: 'no' })).toThrow();
  });

  it('names a pin without moving it', async () => {
    const at = [-115.21001, 36.20002] as const;
    expect(await setup(answering(feature({ name: undefined }))).describe(at)).toMatchObject({ name: '12 W Sahara Ave', at, kind: 'address' });
    expect(await setup(answering(feature({ type: 'street', name: 'South Decatur Boulevard' }))).describe(at)).toMatchObject({ name: 'S Decatur Blvd', at });
    expect(await setup(answering()).describe(at)).toMatchObject({ name: 'Pin on the map', kind: 'pin', at });
    expect(await setup(vi.fn(async () => { throw new Error('down'); })).describe(at)).toMatchObject({ kind: 'pin', at });
    const get = answering(feature());
    expect(await setup(get).describe([-120, 36])).toMatchObject({ kind: 'pin', detail: 'Outside the Las Vegas area' });
    expect(get).not.toHaveBeenCalled();
  });

  it('shortens street names like road signs do', () => {
    expect(shortStreet('South Decatur Boulevard')).toBe('S Decatur Blvd');
    expect(shortStreet('North Street')).toBe('North St');
    expect(shortStreet('Broadway')).toBe('Broadway');
  });
});
