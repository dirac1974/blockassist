import type { Frame, XY } from './camera';

export const POLE = 20; // px between the plate and the place
const EDGE = 8; // px to the side of the open part
const HOLD = 16; // the pole never leaves the plate

export interface SignBox { foot: XY; width: number; height: number }
export interface SignSpot { left: number; top: number; pole: number }

const overlap = (a: SignSpot, aw: number, b: SignSpot, bw: number, h: number) =>
  a.left < b.left + bw + 6 && b.left < a.left + aw + 6 && a.top < b.top + h + 6 && b.top < a.top + h + 6;

// Plates stand centered on their pole. Near the side they slide inwards; when two meet they slide apart
// like flags, and when the poles are too close for that the second one stands taller.
export function placeSigns(signs: readonly SignBox[], { width, padding }: Frame): SignSpot[] {
  const inside = (left: number, s: SignBox) => {
    const kept = Math.min(width - padding.right - EDGE - s.width, Math.max(padding.left + EDGE, left));
    return Math.min(s.foot.x - HOLD, Math.max(s.foot.x - s.width + HOLD, kept));
  };
  const spots = signs.map((s) => ({ left: inside(s.foot.x - s.width / 2, s), top: s.foot.y - POLE - s.height, pole: POLE }));
  const [a, b] = spots;
  const [sa, sb] = signs;
  if (!a || !b || !sa || !sb || !overlap(a, sa.width, b, sb.width, sa.height)) return spots;
  const aWest = sa.foot.x <= sb.foot.x;
  a.left = inside(aWest ? sa.foot.x - sa.width + HOLD : sa.foot.x - HOLD, sa);
  b.left = inside(aWest ? sb.foot.x - HOLD : sb.foot.x - sb.width + HOLD, sb);
  if (overlap(a, sa.width, b, sb.width, sa.height)) {
    b.top = Math.min(b.top, a.top - sb.height - 6);
    b.pole = sb.foot.y - b.top - sb.height;
  }
  return spots;
}
