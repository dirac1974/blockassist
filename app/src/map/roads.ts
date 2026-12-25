import type { LngLat } from '@blockassist/core';
import { decodePolyline } from '../adapters/geo/geometry';
import { toWorld, type XY } from './camera';
import data from './data/vegas.json';

// The drawn map: main roads of the Las Vegas valley from OpenStreetMap, shipped with the app.
// Points are pixels at zoom 14 measured from ORIGIN, so one scale factor fits them to any view.
export const DRAWN_ZOOM = 14;
const ORIGIN = toWorld([-115.17, 36.13], DRAWN_ZOOM);

export function toDrawn(at: LngLat): XY {
  const p = toWorld(at, DRAWN_ZOOM);
  return { x: p.x - ORIGIN.x, y: p.y - ORIGIN.y };
}

export type RoadClass = 'a' | 'b' | 'c' | 'd'; // freeways, main roads, through roads, larger neighborhood streets
export interface Road { cls: RoadClass; name: string; lines: XY[][] }

const line = (text: string) => decodePolyline(text).map(toDrawn);
const round = (v: number) => Math.round(v * 10) / 10;
const toPath = (points: XY[]) => points.map((p, i) => `${i ? 'L' : 'M'}${round(p.x)} ${round(p.y)}`).join('');

function build() {
  const roads: Road[] = (data.roads as unknown as [RoadClass, string, string[]][]).map(([cls, name, lines]) => ({ cls, name, lines: lines.map(line) }));
  const path = (cls: RoadClass) => roads.filter((r) => r.cls === cls).flatMap((r) => r.lines.map(toPath)).join('');
  const area = (lines: string[]) => lines.map((l) => `${toPath(line(l))}Z`).join('');
  return {
    roads,
    paths: {
      a: path('a'), b: path('b'), c: path('c'), d: path('d'),
      park: area(data.park), water: area(data.water), airport: area(data.airport), runway: data.runway.map((l) => toPath(line(l))).join(''),
    },
  };
}
let built: ReturnType<typeof build> | null = null;
export const drawnRoads = () => (built ??= build());
