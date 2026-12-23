import type { LngLat } from '@blockassist/core';

const EARTH = 6371008.8;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function distanceMeters(a: LngLat, b: LngLat): number {
  const h = Math.sin(rad(b[1] - a[1]) / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(rad(b[0] - a[0]) / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lengthMeters(points: readonly LngLat[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distanceMeters(points[i - 1]!, points[i]!);
  return sum;
}

// Degrees clockwise from north, 0..360.
export function bearing(a: LngLat, b: LngLat): number {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// The signed turn from one heading to another, -180..180, so 350 to 10 is +20 and never -340.
export function shortestTurn(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}

const mix = (a: LngLat, b: LngLat, t: number): LngLat => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

// Where something is after travelling a number of meters along a line.
export function positionAtMeters(points: readonly LngLat[], meters: number): { at: LngLat; bearing: number } | null {
  const first = points[0];
  if (!first) return null;
  let left = Math.max(0, meters);
  let heading = 0;
  let last = first;
  for (let i = 1; i < points.length; i++) {
    const b = points[i]!;
    const step = distanceMeters(last, b);
    if (step === 0) continue;
    heading = bearing(last, b);
    if (left <= step) return { at: mix(last, b, left / step), bearing: heading };
    left -= step;
    last = b;
  }
  return { at: last, bearing: heading };
}

// t is the share of the whole distance: 0 is the start, 1 is the end.
export function positionAlong(points: readonly LngLat[], t: number): { at: LngLat; bearing: number } | null {
  return positionAtMeters(points, Math.min(1, Math.max(0, t)) * lengthMeters(points));
}

// The closest spot on a line, as meters from its start.
export function nearestOnLine(points: readonly LngLat[], p: LngLat): { fromStart: number; away: number } | null {
  if (points.length < 2) return null;
  const kx = Math.cos(rad(p[1]));
  let best = { fromStart: 0, away: Infinity };
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = (b[0] - a[0]) * kx;
    const dy = b[1] - a[1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.min(1, Math.max(0, ((p[0] - a[0]) * kx * dx + (p[1] - a[1]) * dy) / len)) : 0;
    const step = distanceMeters(a, b);
    const away = distanceMeters(p, mix(a, b, t));
    if (away < best.away) best = { fromStart: walked + step * t, away };
    walked += step;
  }
  return best;
}

// Douglas-Peucker: drops points that change the drawn line by less than the tolerance.
export function simplify(points: readonly LngLat[], toleranceMeters: number): LngLat[] {
  if (points.length < 3) return [...points];
  const keep = new Set([0, points.length - 1]);
  const work: [number, number][] = [[0, points.length - 1]];
  for (let span = work.pop(); span; span = work.pop()) {
    const [from, to] = span;
    let worst = toleranceMeters;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const away = nearestOnLine([points[from]!, points[to]!], points[i]!)!.away;
      if (away > worst) {
        worst = away;
        at = i;
      }
    }
    if (at > 0) {
      keep.add(at);
      work.push([from, at], [at, to]);
    }
  }
  return points.filter((_, i) => keep.has(i));
}

// Google's encoded polyline format with 5 decimals (about 1 meter).
export function decodePolyline(text: string): LngLat[] {
  const out: LngLat[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let value = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = text.charCodeAt(i++) - 63;
      value |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e5, lat / 1e5]);
  }
  return out;
}
