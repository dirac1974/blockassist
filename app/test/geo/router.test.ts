import { describe, expect, it, vi } from 'vitest';
import type { LngLat } from '@blockassist/core';
import { distanceMeters, lengthMeters } from '../../src/adapters/geo/geometry';
import { FAMILIAR_PLACES, PRACTICE_HOME } from '../../src/adapters/geo/places.data';
import type { GetJson } from '../../src/adapters/geo/remote';
import { createRouter } from '../../src/adapters/geo/router';
import bundled from '../../src/adapters/geo/routes.data.json';

const all = [...FAMILIAR_PLACES, PRACTICE_HOME];
const at = (id: string) => all.find((p) => p.id === id)!.at;
const FROM: LngLat = [-115.25, 36.15];
const TO: LngLat = [-115.2, 36.15];
const good = { code: 'Ok', routes: [{ distance: 5100.4, duration: 400.6, geometry: '_{q{EnfadUfBowH' }], waypoints: [{ distance: 3 }, { distance: 8 }] };

describe('router', () => {
  it('serves every bundled pair without a request, starting and ending near its places', async () => {
    const get = vi.fn<GetJson>();
    const { route } = createRouter({ getJson: get, remote: true });
    const pairs = Object.keys(bundled.routes);
    expect(pairs.length).toBeGreaterThan(40);
    for (const pair of pairs) {
      const [a, b] = pair.split('>') as [string, string];
      const r = await route(at(a), at(b));
      expect(r.source, pair).toBe('bundled');
      expect(distanceMeters(r.points[0]!, at(a)), pair).toBeLessThan(400);
      expect(distanceMeters(r.points.at(-1)!, at(b)), pair).toBeLessThan(400);
      expect(Math.abs(lengthMeters(r.points) - r.meters) / r.meters, pair).toBeLessThan(0.03);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it('asks once for a live route and remembers it', async () => {
    const get = vi.fn<GetJson>(async () => good);
    const { route } = createRouter({ getJson: get, remote: true });
    const [a, b] = await Promise.all([route(FROM, TO), route(FROM, TO)]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({ source: 'live', meters: 5100, seconds: 401 });
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]).toEqual([expect.stringContaining('/driving/-115.25000,36.15000;-115.20000,36.15000?'), 5000]);
  });

  it.each<[string, GetJson]>([
    ['the service is down', async () => { throw new Error('down'); }],
    ['there is no route', async () => ({ code: 'NoRoute' })],
    ['the answer is not a route', async () => ({ code: 'Ok', routes: [{}] })],
    ['the point is far from any road', async () => ({ ...good, waypoints: [{ distance: 900 }, { distance: 1 }] })],
  ])('estimates when %s', async (_, getJson) => {
    const r = await createRouter({ getJson, remote: true }).route(FROM, TO);
    expect(r.source).toBe('estimate');
    expect(r.points).toEqual([FROM, TO]);
    expect(r.meters).toBe(Math.round(distanceMeters(FROM, TO) * 1.3));
    expect(r.seconds).toBeGreaterThan(0);
  });

  it('sends nothing when remote is off or a point is outside the area', async () => {
    const get = vi.fn<GetJson>();
    expect((await createRouter({ getJson: get, remote: false }).route(FROM, TO)).source).toBe('estimate');
    expect((await createRouter({ getJson: get, remote: true }).route(FROM, [-118.2, 34])).source).toBe('estimate');
    expect(get).not.toHaveBeenCalled();
  });
});
