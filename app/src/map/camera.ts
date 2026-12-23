import type { LngLat } from '@blockassist/core';
import { SERVICE_AREA } from '../adapters/geo/area';
import type { Padding } from './types';

// One camera drives both maps, so they line up exactly when one replaces the other.
// center is the place shown in the middle of the open (unpadded) part. North is always up.
export interface Camera { center: LngLat; zoom: number }
export interface Frame { width: number; height: number; padding: Padding }
export interface XY { x: number; y: number }

export const MIN_ZOOM = 8.8;
export const MAX_ZOOM = 18;
const TILE = 512;

export function toWorld([lng, lat]: LngLat, zoom: number): XY {
  const size = TILE * 2 ** zoom;
  const s = Math.sin((lat * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * size, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size };
}

export function fromWorld({ x, y }: XY, zoom: number): LngLat {
  const size = TILE * 2 ** zoom;
  return [(x / size) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / size))) * 180) / Math.PI];
}

export const middle = ({ width, height, padding: p }: Frame): XY => ({ x: (p.left + width - p.right) / 2, y: (p.top + height - p.bottom) / 2 });

export function toScreen(camera: Camera, frame: Frame, at: LngLat): XY {
  const c = toWorld(camera.center, camera.zoom);
  const p = toWorld(at, camera.zoom);
  const m = middle(frame);
  return { x: p.x - c.x + m.x, y: p.y - c.y + m.y };
}

export function toMap(camera: Camera, frame: Frame, point: XY): LngLat {
  const c = toWorld(camera.center, camera.zoom);
  const m = middle(frame);
  return fromWorld({ x: point.x - m.x + c.x, y: point.y - m.y + c.y }, camera.zoom);
}

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

// The nearest allowed view, or null when the numbers make no sense. margin: degrees around the service area.
export function keepInArea({ center: [lng, lat], zoom }: Camera, margin = 0): Camera | null {
  if (!Number.isFinite(lng) || !Number.isFinite(lat) || !Number.isFinite(zoom)) return null;
  const [west, south, east, north] = SERVICE_AREA;
  return { center: [clamp(lng, west - margin, east + margin), clamp(lat, south - margin, north + margin)], zoom: clamp(zoom, MIN_ZOOM, MAX_ZOOM) };
}

// Neither of these two knows the edges: the camera control applies them to every change.
export function moveBy(camera: Camera, dx: number, dy: number): Camera {
  const c = toWorld(camera.center, camera.zoom);
  return { center: fromWorld({ x: c.x - dx, y: c.y - dy }, camera.zoom), zoom: camera.zoom };
}

// Zooms while the place under one screen point stays under it.
export function zoomAt(camera: Camera, frame: Frame, zoom: number, point: XY = middle(frame)): Camera {
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  const held = toWorld(toMap(camera, frame, point), next);
  const m = middle(frame);
  return { center: fromWorld({ x: held.x - point.x + m.x, y: held.y - point.y + m.y }, next), zoom: next };
}

// Shrinks padding that leaves almost nothing, for example a tall panel on a small phone.
export function usable(width: number, height: number, padding: Padding): Padding {
  const fit = (a: number, b: number, total: number, least: number) => {
    const k = a + b > 0 ? clamp((total - least) / (a + b), 0, 1) : 1;
    return [a * k, b * k] as const;
  };
  const [left, right] = fit(padding.left, padding.right, width, Math.min(width, 200));
  const [top, bottom] = fit(padding.top, padding.bottom, height, Math.min(height, 160));
  return { top, right, bottom, left };
}

// The closest view that shows every point, with room for the signs that stand on them.
export function fitTo(points: readonly LngLat[], frame: Frame, room: Padding, closest: number): Camera | null {
  if (!points.length) return null;
  const world = points.map((p) => toWorld(p, 0));
  const left = Math.min(...world.map((p) => p.x));
  const right = Math.max(...world.map((p) => p.x));
  const top = Math.min(...world.map((p) => p.y));
  const bottom = Math.max(...world.map((p) => p.y));
  const { padding: p, width, height } = frame;
  const wide = Math.max(40, width - p.left - p.right - room.left - room.right);
  const high = Math.max(40, height - p.top - p.bottom - room.top - room.bottom);
  const zoom = clamp(Math.log2(Math.min(wide / Math.max(right - left, 1e-9), high / Math.max(bottom - top, 1e-9))), MIN_ZOOM, closest);
  const k = 2 ** zoom;
  // The middle of the points sits in the middle of what is left after leaving that room.
  const x = ((left + right) / 2) * k - (room.left - room.right) / 2;
  const y = ((top + bottom) / 2) * k - (room.top - room.bottom) / 2;
  return { center: fromWorld({ x, y }, zoom), zoom };
}

export function between(a: Camera, b: Camera, t: number): Camera {
  if (t >= 1) return b;
  const zoom = a.zoom + (b.zoom - a.zoom) * t;
  const from = toWorld(a.center, zoom);
  const to = toWorld(b.center, zoom);
  return { center: fromWorld({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }, zoom), zoom };
}
