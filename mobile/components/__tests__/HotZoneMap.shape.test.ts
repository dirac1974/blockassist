// MAP-001: rendering happens inside react-native-maps, which isn't part of
// our vitest runtime. We assert the data the map consumes comes from
// services/hot-zones (single source of truth) and the key guard.

import { describe, it, expect } from 'vitest';
import { HOT_ZONES, getCentroid } from '../../services/hot-zones';
import { canRenderMap, toMapShapes } from '../hot-zone-shapes';

describe('HotZoneMap render data', () => {
  it('renders one polygon per HOT_ZONES entry, same ids and order', () => {
    expect(toMapShapes().map((s) => s.id)).toEqual(HOT_ZONES.map((z) => z.id));
  });

  it('every vertex is HOT_ZONES translated from {lat,lng} to {latitude,longitude}', () => {
    const shapes = toMapShapes();
    HOT_ZONES.forEach((zone, i) => {
      expect(shapes[i]!.coordinates).toEqual(zone.polygon.map((p) => ({ latitude: p.lat, longitude: p.lng })));
      expect(shapes[i]!.demandMultiplier).toBe(zone.demandMultiplier);
    });
  });

  it('every zone has a colour', () => {
    for (const s of toMapShapes()) expect(s.color).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it('the component no longer carries its own hard-coded polygons', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const src = readFileSync(fileURLToPath(new URL('../HotZoneMap.tsx', import.meta.url)), 'utf8');
    expect(src).toContain('toMapShapes');
    expect(src).not.toMatch(/latitude:\s*36\.\d+,\s*longitude/);
  });

  it('every zone centroid is finite', () => {
    for (const zone of HOT_ZONES) {
      const c = getCentroid(zone);
      expect(Number.isFinite(c.lat)).toBe(true);
      expect(Number.isFinite(c.lng)).toBe(true);
    }
  });
});

describe('canRenderMap (no crash without a Maps key)', () => {
  it('iOS renders without a key (Apple Maps)', () => {
    expect(canRenderMap('ios', undefined)).toBe(true);
  });
  it('Android needs a real key', () => {
    expect(canRenderMap('android', undefined)).toBe(false);
    expect(canRenderMap('android', '')).toBe(false);
    expect(canRenderMap('android', 'REPLACE_WITH_ANDROID_GOOGLE_MAPS_KEY')).toBe(false);
    expect(canRenderMap('android', 'AIzaRealKey')).toBe(true);
  });
});
