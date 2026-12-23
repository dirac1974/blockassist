import type { LngLat } from '@blockassist/core';
import { lengthMeters, positionAtMeters, simplify } from './geometry';

const SHORTEST_CUT = 300; // meters
const CUT_SHARE = 0.15;
const DETAIL = 45; // meters

function turnFrom(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return (((h ^ (h >>> 13)) >>> 0) / 4294967296) * 2 * Math.PI;
}

// The shape of a ride for neighbor reviewers, 0..1 on both axes, with no street names.
//
// A reviewer needs to see a detour, not where somebody lives. So both ends are cut off (that is where
// homes are), the line is turned by an angle nobody is told, moved, and scaled to fill the square.
// Place, size and compass direction are gone, so no arithmetic brings the coordinates back. Small bends
// are dropped as well, because an exact shape could be looked for on a road map; a long, unusual route
// could still be recognized by someone determined, so this lowers the risk and does not remove it.
//
// The seed keeps the drawing still between visits. Never show the seed to a reviewer.
// Returns [] when the ride is too short to draw without giving an end away.
export function sketchRoute(points: readonly LngLat[], seed: string): { x: number; y: number }[] {
  const total = lengthMeters(points);
  const cut = Math.max(SHORTEST_CUT, total * CUT_SHARE);
  if (total < cut * 2 + SHORTEST_CUT) return [];

  const middle: LngLat[] = [positionAtMeters(points, cut)!.at];
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    walked += lengthMeters([points[i - 1]!, points[i]!]);
    if (walked > cut && walked < total - cut) middle.push(points[i]!);
  }
  middle.push(positionAtMeters(points, total - cut)!.at);

  const angle = turnFrom(seed);
  const kx = Math.cos((middle[0]![1] * Math.PI) / 180);
  const turned = simplify(middle, DETAIL).map(([lng, lat]) => {
    const x = lng * kx;
    return [x * Math.cos(angle) - lat * Math.sin(angle), -(x * Math.sin(angle) + lat * Math.cos(angle))] as const;
  });
  const xs = turned.map((p) => p[0]);
  const ys = turned.map((p) => p[1]);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(...xs) - left;
  const height = Math.max(...ys) - top;
  const size = Math.max(width, height);
  if (size === 0) return [];
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return turned.map(([x, y]) => ({ x: round((x - left + (size - width) / 2) / size), y: round((y - top + (size - height) / 2) / size) }));
}
