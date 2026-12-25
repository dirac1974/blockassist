import type { LngLat } from '@blockassist/core';
import { useEffect, useRef, useState } from 'react';
import { distanceMeters, lengthMeters, nearestOnLine, positionAtMeters, shortestTurn } from '../adapters/geo/geometry';

export interface Pose { at: LngLat; bearing: number } // bearing may pass 360, so that turning stays continuous

const FIRST = 1000; // ms, before the time between two reports is known
const SHORTEST = 150;
const LONGEST = 2500;
const JUMP = 4000; // meters: too far to be one move
const ON_ROUTE = 45; // meters
const TURN_TIME = 140; // ms

// The straight way, or along the route when both ends are on it, so the car follows the bends.
export function pathBetween(from: LngLat, to: LngLat, route: readonly LngLat[]): (t: number) => { at: LngLat; bearing: number | null } {
  const a = nearestOnLine(route, from);
  const b = nearestOnLine(route, to);
  if (a && b && a.away < ON_ROUTE && b.away < ON_ROUTE && Math.abs(b.fromStart - a.fromStart) < distanceMeters(from, to) * 2.5 + 30) {
    const back = b.fromStart < a.fromStart;
    return (t) => {
      const spot = positionAtMeters(route, a.fromStart + (b.fromStart - a.fromStart) * t)!;
      return { at: spot.at, bearing: back ? spot.bearing + 180 : spot.bearing };
    };
  }
  return (t) => ({ at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], bearing: null });
}

// Positions arrive now and then; the car on screen moves all the time. It takes as long for each step as
// passed between the last two reports, so it keeps rolling instead of stopping and starting.
export function useGlide(target: Pose | null, route: readonly LngLat[], reducedMotion: boolean): Pose | null {
  const [pose, setPose] = useState<Pose | null>(target);
  const shown = useRef<Pose | null>(target);
  const reportedAt = useRef<number | null>(null);
  const line = useRef(route);
  line.current = route;

  const lng = target?.at[0];
  const lat = target?.at[1];
  const heading = target?.bearing;
  useEffect(() => {
    const put = (next: Pose | null) => { shown.current = next; setPose(next); };
    if (lng === undefined || lat === undefined || heading === undefined) { reportedAt.current = null; return put(null); }
    const to: Pose = { at: [lng, lat], bearing: heading };
    const from = shown.current;
    const now = performance.now();
    const time = reportedAt.current === null ? FIRST : Math.min(LONGEST, Math.max(SHORTEST, now - reportedAt.current));
    reportedAt.current = now;
    if (!from || reducedMotion || distanceMeters(from.at, to.at) > JUMP) return put(to);

    const path = lengthMeters([from.at, to.at]) > 0.5 ? pathBetween(from.at, to.at, line.current) : () => ({ at: to.at, bearing: null });
    let frame = 0;
    let last = now;
    let angle = from.bearing;
    const tick = () => {
      const at = performance.now();
      const t = Math.min(1, (at - now) / time);
      const spot = path(t);
      const turn = shortestTurn(angle, spot.bearing !== null && t < 1 ? spot.bearing : to.bearing);
      angle += turn * Math.min(1, (at - last) / TURN_TIME);
      last = at;
      put({ at: spot.at, bearing: angle });
      if (t < 1 || Math.abs(turn) > 0.5) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [lng, lat, heading, reducedMotion]);

  return pose;
}
