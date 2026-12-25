import { LANDMARKS } from '../adapters/geo/places.data';
import type { XY } from './camera';
import { drawnRoads, toDrawn, type RoadClass } from './roads';

export interface Label { key: string; text: string; at: XY; angle: number; kind: 'road' | 'landmark' } // at: drawn units
export interface Blocked { x: number; y: number; r: number } // screen pixels, measured from the drawn origin
interface View { left: number; top: number; right: number; bottom: number } // drawn units

export const ROAD_TEXT = 14;
export const LANDMARK_TEXT = 15;
const LETTER = 0.54; // average width of a letter in ems

const SHOW_FROM: Record<RoadClass, number> = { a: 0, b: 11, c: 12.8, d: 14.5 };
const MOST = 26;

// The piece of a line inside the view. Streets here run straight for miles, far past the screen.
export function clip(a: XY, b: XY, v: View): [XY, XY] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let from = 0;
  let to = 1;
  for (const [step, room] of [[-dx, a.x - v.left], [dx, v.right - a.x], [-dy, a.y - v.top], [dy, v.bottom - a.y]] as const) {
    if (step === 0) {
      if (room < 0) return null;
    } else if (step < 0) from = Math.max(from, room / step);
    else to = Math.min(to, room / step);
  }
  return from < to ? [{ x: a.x + dx * from, y: a.y + dy * from }, { x: a.x + dx * to, y: a.y + dy * to }] : null;
}

// Chooses which names to write and where: each road once, on a straight piece near the middle of the
// view, and never across another name, a sign or the route. scale = screen pixels per drawn unit.
export function chooseLabels(view: View, zoom: number, scale: number, blocked: readonly Blocked[] = []): Label[] {
  const center = { x: (view.left + view.right) / 2, y: (view.top + view.bottom) / 2 };
  const taken: Blocked[] = [...blocked];
  const out: Label[] = [];

  const claim = (at: XY, angle: number, width: number, height: number) => {
    const steps = Math.max(1, Math.ceil(width / height));
    const dots = Array.from({ length: steps + 1 }, (_, i) => {
      const d = (i / steps - 0.5) * width;
      return { x: at.x * scale + Math.cos(angle) * d, y: at.y * scale + Math.sin(angle) * d, r: height * 0.75 };
    });
    if (dots.some((d) => taken.some((t) => Math.hypot(d.x - t.x, d.y - t.y) < d.r + t.r))) return false;
    taken.push(...dots);
    return true;
  };

  if (zoom >= 11.5) {
    for (const { name, at } of LANDMARKS) {
      const p = toDrawn(at);
      const half = (name.length * LANDMARK_TEXT * LETTER) / 2 / scale;
      if (p.x - half < view.left || p.x + half > view.right || p.y < view.top || p.y > view.bottom) continue;
      if (claim(p, 0, name.length * LANDMARK_TEXT * LETTER + 10, LANDMARK_TEXT + 6)) out.push({ key: `l-${name}`, text: name, at: p, angle: 0, kind: 'landmark' });
    }
  }

  for (const road of drawnRoads().roads) {
    if (out.length >= MOST) break;
    if (zoom < SHOW_FROM[road.cls]) continue;
    const width = road.name.length * ROAD_TEXT * LETTER;
    const need = width / scale;
    const spots: { at: XY; angle: number; far: number }[] = [];
    for (const line of road.lines) {
      for (let i = 1; i < line.length; i++) {
        const part = clip(line[i - 1]!, line[i]!, view);
        if (!part) continue;
        const [a, b] = part;
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        if (length < need * 0.8) continue;
        let angle = Math.atan2(b.y - a.y, b.x - a.x);
        if (angle > Math.PI / 2 || angle <= -Math.PI / 2) angle += Math.PI;
        for (const t of [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9]) {
          const at = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          const mx = Math.abs(Math.cos(angle)) * need * 0.5;
          const my = Math.abs(Math.sin(angle)) * need * 0.5;
          if (at.x - mx < view.left || at.x + mx > view.right || at.y - my < view.top || at.y + my > view.bottom) continue;
          spots.push({ at, angle, far: Math.hypot(at.x - center.x, at.y - center.y) });
        }
      }
    }
    spots.sort((p, q) => p.far - q.far);
    const spot = spots.slice(0, 60).find((s) => claim(s.at, s.angle, width + 8, ROAD_TEXT));
    if (spot && !out.some((l) => l.text === road.name)) out.push({ key: `r-${road.name}`, text: road.name, at: spot.at, angle: spot.angle, kind: 'road' });
  }
  return out;
}
