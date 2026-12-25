import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { describe, expect, it } from 'vitest';
import type { LngLat } from '@blockassist/core';
import { distanceMeters } from '../../src/adapters/geo/geometry';
import { FAMILIAR_PLACES } from '../../src/adapters/geo/places.data';
import { between, fitTo, fromWorld, keepInArea, moveBy, toMap, toScreen, toWorld, usable, zoomAt, type Camera, type Frame } from '../../src/map/camera';
import { chooseLabels, clip } from '../../src/map/chooseLabels';
import { MAP_COLORS } from '../../src/map/palette';
import { placeSigns } from '../../src/map/placeSigns';
import { drawnRoads } from '../../src/map/roads';
import { mapStyle } from '../../src/map/style';
import { pathBetween } from '../../src/map/useGlide';

const PAD = { top: 10, right: 20, bottom: 300, left: 40 };
const frame: Frame = { width: 390, height: 760, padding: PAD };
const camera: Camera = { center: [-115.17, 36.13], zoom: 13 };
const near = (a: LngLat, b: LngLat) => expect(distanceMeters(a, b)).toBeLessThan(0.01);

describe('camera', () => {
  it('goes to the screen and back', () => {
    near(fromWorld(toWorld([-115.2, 36.1], 15), 15), [-115.2, 36.1]);
    expect(toScreen(camera, frame, camera.center)).toEqual({ x: 205, y: 235 });
    near(toMap(camera, frame, toScreen(camera, frame, [-115.18, 36.12])), [-115.18, 36.12]);
  });

  it('shows every point inside the open part', () => {
    const points = FAMILIAR_PLACES.map((p) => p.at);
    const room = { top: 60, right: 30, bottom: 20, left: 30 };
    const fitted = fitTo(points, frame, room, 15)!;
    for (const p of points) {
      const s = toScreen(fitted, frame, p);
      expect(s.x).toBeGreaterThanOrEqual(PAD.left + room.left - 0.01);
      expect(s.x).toBeLessThanOrEqual(390 - PAD.right - room.right + 0.01);
      expect(s.y).toBeGreaterThanOrEqual(PAD.top + room.top - 0.01);
      expect(s.y).toBeLessThanOrEqual(760 - PAD.bottom - room.bottom + 0.01);
    }
    expect(fitTo([], frame, room, 15)).toBeNull();
    expect(fitTo([camera.center], frame, room, 15)!.zoom).toBe(15);
  });

  it('keeps the held point still while zooming, and stays in the area', () => {
    const finger = { x: 100, y: 120 };
    near(toMap(zoomAt(camera, frame, 14.5, finger), frame, finger), toMap(camera, frame, finger));
    near(zoomAt(camera, frame, 14.5).center, camera.center);
    expect(keepInArea(moveBy(camera, -1e6, 0))!.center[0]).toBe(-114.92);
    expect(keepInArea(moveBy(camera, NaN, 0))).toBeNull();
    expect(keepInArea(moveBy(camera, Infinity, 0))).toBeNull();
    expect(zoomAt(camera, frame, 40).zoom).toBe(18);
  });

  it('ends exactly at the target and leaves room next to big panels', () => {
    const to: Camera = { center: [-115.1, 36.2], zoom: 11 };
    expect(between(camera, to, 1)).toBe(to);
    const p = usable(390, 400, { top: 0, right: 0, bottom: 390, left: 0 });
    expect(400 - p.bottom).toBeCloseTo(160);
    expect(usable(390, 760, PAD)).toEqual(PAD);
  });
});

describe('signs', () => {
  const box = (x: number, y: number, width = 150) => ({ foot: { x, y }, width, height: 42 });
  it('stay in the open part, on their pole', () => {
    const [s] = placeSigns([box(50, 200)], frame);
    expect(s!.left).toBe(34);
    expect(placeSigns([box(200, 200)], frame)[0]!.left).toBe(125);
    const out = placeSigns([box(-100, 200)], frame)[0]!;
    expect(out.left).toBe(-116);
  });
  it.each([[box(180, 300), box(220, 310)], [box(200, 300), box(204, 302)], [box(100, 200), box(300, 420)]])('never cover each other', (a, b) => {
    const [p, q] = placeSigns([a, b], frame) as [ReturnType<typeof placeSigns>[0], ReturnType<typeof placeSigns>[0]];
    const apart = p.left + a.width <= q.left || q.left + b.width <= p.left || p.top + 42 <= q.top || q.top + 42 <= p.top;
    expect(apart).toBe(true);
    for (const [spot, s] of [[p, a], [q, b]] as const) {
      expect(spot.left).toBeLessThan(s.foot.x);
      expect(spot.left + s.width).toBeGreaterThan(s.foot.x);
      expect(spot.top + s.height + spot.pole).toBeCloseTo(s.foot.y);
    }
  });
});

describe('drawn map', () => {
  it('knows the main roads', () => {
    const names = new Set(drawnRoads().roads.map((r) => r.name));
    for (const n of ['I-15', 'Las Vegas Blvd', 'Flamingo Rd', 'Sahara Ave', 'Decatur Blvd', 'Maryland Pkwy']) expect(names, n).toContain(n);
  });
  it('writes each road once and keeps names off blocked spots', () => {
    const view = { left: -300, top: -300, right: 300, bottom: 300 };
    const labels = chooseLabels(view, 14, 1);
    expect(labels.length).toBeGreaterThan(5);
    expect(new Set(labels.map((l) => l.text)).size).toBe(labels.length);
    expect(chooseLabels(view, 14, 1, [{ x: 0, y: 0, r: 1000 }])).toEqual([]);
  });
  it('cuts lines at the view', () => {
    const v = { left: 0, top: 0, right: 10, bottom: 10 };
    expect(clip({ x: -10, y: 5 }, { x: 20, y: 5 }, v)).toEqual([{ x: 0, y: 5 }, { x: 10, y: 5 }]);
    expect(clip({ x: -10, y: 15 }, { x: 20, y: 15 }, v)).toBeNull();
  });
});

describe('car', () => {
  const route: LngLat[] = [[-115.2, 36.1], [-115.19, 36.1], [-115.19, 36.11]];
  it('follows the bend of the route', () => {
    const half = pathBetween([-115.193, 36.1], [-115.19, 36.103], route)(0.5);
    expect(distanceMeters(half.at, [-115.19, 36.1])).toBeLessThan(60);
  });
  it('goes straight when it is off the route', () => {
    const half = pathBetween([-115.193, 36.12], [-115.19, 36.13], route)(0.5);
    expect(half.at[1]).toBeCloseTo(36.125);
    expect(half.bearing).toBeNull();
  });
});

describe('tile style', () => {
  it.each(['light', 'dark'] as const)('%s is valid and names no host but the tile server', (scheme) => {
    const style = mapStyle(MAP_COLORS[scheme], 'Overpass_700Bold');
    expect(validateStyleMin(style as never)).toEqual([]);
    expect([...JSON.stringify(style).matchAll(/https?:\/\/([^/"]+)/g)].map((m) => m[1])).toEqual(['tiles.openfreemap.org']);
  });
});

// Different versions of the two files fail only in the browser, as a map that never loads.
it('serves the worker of the installed MapLibre version', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url));
  expect(read('../../public/maplibre-gl-worker.mjs').equals(read('../../node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs'))).toBe(true);
});
