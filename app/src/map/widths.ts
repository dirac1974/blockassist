import type { LngLat } from '@blockassist/core';

// Line widths in pixels by zoom, shared by the drawn map and the tile style so neither jumps.
type Stops = readonly (readonly [zoom: number, px: number])[];
export const ROAD_WIDTH = {
  a: [[10, 3], [12, 5], [14, 9], [16, 16], [18, 34]],
  b: [[10, 1.2], [12, 3], [14, 7], [16, 14], [18, 32]],
  c: [[10, 0.5], [12, 1.8], [14, 5], [16, 11], [18, 28]],
  d: [[12, 0.8], [14, 3], [16, 9], [18, 24]],
} as const satisfies Record<string, Stops>;
export const ROUTE_WIDTH: Stops = [[10, 6], [13, 8], [16, 11], [18, 14]];

export function widthAt(stops: Stops, zoom: number): number {
  const first = stops[0]!;
  if (zoom <= first[0]) return first[1];
  for (let i = 1; i < stops.length; i++) {
    const [z1, w1] = stops[i]!;
    const [z0, w0] = stops[i - 1]!;
    if (zoom <= z1) return w0 + ((w1 - w0) * (zoom - z0)) / (z1 - z0);
  }
  return stops[stops.length - 1]![1];
}
export const routeEdgeWidth = (zoom: number) => widthAt(ROUTE_WIDTH, zoom) + 6;

export const isEstimate = (route: readonly LngLat[]) => route.length === 2;
