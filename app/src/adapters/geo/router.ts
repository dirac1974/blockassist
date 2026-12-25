import type { LngLat, RouteInfo } from '@blockassist/core';
import type { Router } from '../../ports';
import { inServiceArea } from './area';
import { decodePolyline, distanceMeters, simplify } from './geometry';
import { FAMILIAR_PLACES, PRACTICE_HOME } from './places.data';
import { createBreaker, createCache, type GetJson } from './remote';
import bundledRoutes from './routes.data.json';

const TIMEOUT = 5000;
const DETAIL = 6; // meters: less than the width of the drawn line
const DETOUR = 1.3; // streets against a straight line
const TYPICAL_SPEED = 12; // meters per second, close to the average of the bundled routes
const NEAR_ENOUGH = 60; // meters between a chosen point and the end of a bundled route
const TOO_FAR_FROM_ROAD = 500;

const NAMED = [...FAMILIAR_PLACES, PRACTICE_HOME];
const placeAt = (at: LngLat) => NAMED.find((p) => distanceMeters(p.at, at) <= NEAR_ENOUGH)?.id;

const BUNDLED = bundledRoutes.routes as unknown as Record<string, [meters: number, seconds: number, line: string]>;

function bundledRoute(from: LngLat, to: LngLat): RouteInfo | null {
  const a = placeAt(from);
  const b = placeAt(to);
  const row = a && b ? BUNDLED[`${a}>${b}`] : undefined;
  return row ? { points: decodePolyline(row[2]), meters: row[0], seconds: row[1], source: 'bundled' } : null;
}

// Two points only: the map draws that as a dashed line, because no real streets are known.
export function estimateRoute(from: LngLat, to: LngLat): RouteInfo {
  const meters = Math.round(distanceMeters(from, to) * DETOUR);
  return { points: [from, to], meters, seconds: Math.round(meters / TYPICAL_SPEED), source: 'estimate' };
}

const spot = (at: LngLat) => `${at[0].toFixed(5)},${at[1].toFixed(5)}`;
export const routeUrl = (from: LngLat, to: LngLat) =>
  `https://router.project-osrm.org/route/v1/driving/${spot(from)};${spot(to)}?overview=full&geometries=polyline&steps=false`;

export function readRoute(answer: unknown): RouteInfo {
  const a = answer as { code?: string; routes?: { distance: number; duration: number; geometry: string }[]; waypoints?: { distance: number }[] } | null;
  const best = a?.routes?.[0];
  if (a?.code !== 'Ok' || !best || typeof best.geometry !== 'string' || !(best.distance >= 0) || !(best.duration >= 0)) throw new Error('no route');
  if (a.waypoints?.some((w) => w.distance > TOO_FAR_FROM_ROAD)) throw new Error('not on a road');
  const points = simplify(decodePolyline(best.geometry), DETAIL);
  if (points.length < 2) throw new Error('no route');
  return { points, meters: Math.round(best.distance), seconds: Math.round(best.duration), source: 'live' };
}

// Bundled routes come first: they were made by the same service, they are instant, and nobody is told
// about the trip. Never throws, so a price can always be made.
export function createRouter({ getJson, remote }: { getJson: GetJson; remote: boolean }): Router {
  const cache = createCache<Promise<RouteInfo>>(40);
  const breaker = createBreaker();

  return {
    async route(from, to) {
      const known = bundledRoute(from, to);
      if (known) return known;
      if (!remote || !breaker.open() || !inServiceArea(from) || !inServiceArea(to)) return estimateRoute(from, to);
      const url = routeUrl(from, to);
      const asked = cache.get(url) ?? getJson(url, TIMEOUT).then(readRoute);
      cache.set(url, asked);
      try {
        const route = await asked;
        breaker.worked();
        return route;
      } catch {
        breaker.failed();
        cache.drop(url);
        return estimateRoute(from, to);
      }
    },
  };
}
