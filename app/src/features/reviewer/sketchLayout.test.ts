import { describe, expect, it } from 'vitest';
import { layoutSketch } from './sketchLayout';

const inside = ({ x, y }: { x: number; y: number }, w: number, h: number) => x >= 0 && x <= w && y >= 0 && y <= h;

describe('the drawing of a ride', () => {
  const shapes = {
    down: [{ x: 0.3, y: 0 }, { x: 0.7, y: 1 }],
    flat: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }],
    back: [{ x: 0, y: 0.1 }, { x: 1, y: 0.4 }, { x: 0.05, y: 0.12 }],
    hook: [{ x: 0, y: 0 }, { x: 0.99, y: 1 }, { x: 1, y: 1 }],
  };
  it.each(Object.entries(shapes))('keeps lines and words inside and the words apart: %s', (_, points) => {
    const d = layoutSketch(points, [{ x: 0, y: 0 }, { x: 0.5, y: 0.9 }], ['Start', 'Final'], 19);
    for (const p of [...d.driven, ...d.plan, d.start, d.tip, ...d.labels]) expect(inside(p, d.width, d.height)).toBe(true);
    const [a, b] = d.labels as [typeof d.labels[0], typeof d.labels[0]];
    expect(Math.abs(a.x - b.x) > 50 || Math.abs(a.y - b.y) > 19).toBe(true);
  });
  it('points the arrow along the ride, not along a tiny last bend', () => {
    expect(layoutSketch(shapes.hook, [], ['Start', 'End'], 19).turn).toBeGreaterThan(20);
  });
});
