import { describe, expect, it } from 'vitest';
import type { LngLat } from '@blockassist/core';
import { bearing, decodePolyline, distanceMeters, lengthMeters, nearestOnLine, positionAlong, shortestTurn, simplify } from '../../src/adapters/geo/geometry';
import { sketchRoute, sketchRoutes } from '../../src/adapters/geo/sketch';

const A: LngLat = [-115.2, 36.1];
const EAST: LngLat = [-115.1, 36.1];
const L: LngLat[] = [A, EAST, [-115.1, 36.2]];

describe('geometry', () => {
  it('measures known distances', () => {
    expect(distanceMeters([0, 0], [0, 1])).toBeCloseTo(111195, -1);
    expect(distanceMeters(A, A)).toBe(0);
    expect(lengthMeters([A])).toBe(0);
  });

  it('gives compass bearings', () => {
    expect(bearing(A, [-115.2, 36.2])).toBeCloseTo(0, 5);
    expect(bearing(A, EAST)).toBeCloseTo(90, 0);
    expect(bearing(EAST, A)).toBeCloseTo(270, 0);
  });

  it('turns the short way', () => {
    expect(shortestTurn(350, 10)).toBe(20);
    expect(shortestTurn(10, 350)).toBe(-20);
    expect(shortestTurn(730, 0)).toBe(-10);
    expect(Math.abs(shortestTurn(0, 180))).toBe(180);
  });

  it('finds positions along a route', () => {
    expect(positionAlong(L, 0)!.at).toEqual(A);
    expect(positionAlong(L, 1)!.at[1]).toBeCloseTo(36.2, 6);
    expect(positionAlong(L, 5)!.at[1]).toBeCloseTo(36.2, 6);
    const early = positionAlong(L, 0.2)!;
    expect(early.bearing).toBeCloseTo(90, 0);
    expect(distanceMeters(A, early.at)).toBeCloseTo(lengthMeters(L) * 0.2, -1);
    expect(positionAlong([], 0.5)).toBeNull();
    expect(positionAlong([A, A], 0.5)!.at).toEqual(A);
  });

  it('finds the nearest spot on a line', () => {
    const spot = nearestOnLine(L, [-115.15, 36.101])!;
    expect(spot.away).toBeCloseTo(111, 0);
    expect(spot.fromStart).toBeCloseTo(distanceMeters(A, EAST) / 2, -1);
    expect(nearestOnLine([A], A)).toBeNull();
  });

  it('simplifies without moving the line more than the tolerance', () => {
    const wavy: LngLat[] = Array.from({ length: 200 }, (_, i) => [-115.2 + i / 2000, 36.1 + Math.sin(i / 9) / 400]);
    const few = simplify(wavy, 20);
    expect(few.length).toBeLessThan(80);
    expect(few[0]).toEqual(wavy[0]);
    expect(few.at(-1)).toEqual(wavy.at(-1));
    for (const p of wavy) expect(nearestOnLine(few, p)!.away).toBeLessThan(20.5);
  });

  it('decodes the documented polyline example', () => {
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@')).toEqual([[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
  });
});

describe('sketch for reviewers', () => {
  const sketch = sketchRoute(L, 'ride-1');
  it('fills 0..1 and is stable for one ride', () => {
    expect(sketch.length).toBeGreaterThan(2);
    for (const p of sketch) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(1);
    }
    const spread = (k: 'x' | 'y') => Math.max(...sketch.map((p) => p[k])) - Math.min(...sketch.map((p) => p[k]));
    expect(Math.max(spread('x'), spread('y'))).toBeCloseTo(1, 2);
    expect(sketchRoute(L, 'ride-1')).toEqual(sketch);
    expect(sketchRoute(L, 'ride-2')).not.toEqual(sketch);
  });

  it('leaves both ends out', () => {
    // A long hook at the very end of a straight ride must not be visible.
    const straight: LngLat[] = [[-115.2, 36.1], [-115.1, 36.1]];
    const hooked: LngLat[] = [...straight, [-115.1, 36.103]];
    expect(sketchRoute(hooked, 'x')).toHaveLength(2);
  });

  it('keeps the shape: the corner of an L stays a right angle', () => {
    const [a, b, c] = sketch as [typeof sketch[0], typeof sketch[0], typeof sketch[0]];
    const dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y);
    expect(Math.abs(dot / (Math.hypot(a.x - b.x, a.y - b.y) * Math.hypot(c.x - b.x, c.y - b.y)))).toBeLessThan(0.03);
  });

  it('draws two lines in one frame, each without its own ends', () => {
    const straight: LngLat[] = [[-115.2, 36.1], [-115.1, 36.1]];
    const detour: LngLat[] = [[-115.2, 36.1], [-115.17, 36.1], [-115.17, 36.13], [-115.13, 36.13], [-115.13, 36.1], [-115.1, 36.1]];
    const [driven, planned] = sketchRoutes([detour, straight], 'ride-1') as [typeof sketch, typeof sketch];
    expect(sketchRoutes([straight, straight], 'x')).toEqual([sketchRoute(straight, 'x'), sketchRoute(straight, 'x')]);
    for (const p of [...driven, ...planned]) expect(Math.min(p.x, p.y) >= 0 && Math.max(p.x, p.y) <= 1).toBe(true);
    // Where the detour leaves the straight way, its corner lies on the planned line.
    const [a, b] = [planned[0]!, planned.at(-1)!];
    const off = (p: typeof a) => Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / Math.hypot(b.x - a.x, b.y - a.y);
    expect(off(driven[1]!)).toBeLessThan(0.005);
    expect(off(driven[2]!)).toBeGreaterThan(0.2);
    // 70% of the straight way is left, so neither end of it can be seen.
    const ninth = Math.hypot(driven[1]!.x - driven[4]!.x, driven[1]!.y - driven[4]!.y); // 40% of the straight way
    expect(Math.hypot(b.x - a.x, b.y - a.y) / ninth).toBeCloseTo(0.7 / 0.4, 1);
  });

  it('draws one line alone if the other is too short', () => {
    expect(sketchRoutes([L, [[-115.2, 36.1], [-115.195, 36.1]]], 'ride-1')).toEqual([sketch, []]);
  });

  it('draws nothing for a ride too short to hide its ends', () => {
    expect(sketchRoute([[-115.2, 36.1], [-115.195, 36.1]], 'x')).toEqual([]);
    expect(sketchRoute([], 'x')).toEqual([]);
  });
});
