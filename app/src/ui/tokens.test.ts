import { describe, expect, it } from 'vitest';
import { contrast } from './contrast';
import { dark, light, size, type, type Colors } from './tokens';

type Role = keyof Colors;
const TEXT: [Role, Role[]][] = [
  ['ink', ['ground', 'panel', 'tint', 'off', 'land']],
  ['soft', ['ground', 'panel', 'tint', 'off']],
  ['goText', ['ground', 'panel']],
  ['dangerText', ['ground', 'panel', 'dangerTint']],
  ['ink', ['dangerTint']],
  ['onGo', ['go', 'goPressed']],
  ['onYou', ['you']],
  ['onDanger', ['danger', 'dangerPressed']],
  ['onSign', ['sign']],
  ['onRibbon', ['ribbon']],
];
const SHAPES: [Role, Role[]][] = [
  ['line', ['ground', 'panel', 'tint']],
  ['goEdge', ['ground', 'panel', 'tint']],
  ['goText', ['tint']],
  ['dangerEdge', ['ground', 'panel', 'dangerTint']],
  ['focus', ['ground', 'panel', 'tint']],
  ['route', ['land', 'road']],
  ['metalDark', ['metal']],
];

describe.each([['light', light], ['dark', dark]] as const)('%s colours', (_name, colors) => {
  it.each(TEXT.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))('text %s on %s is at least 7:1', (fg, bg) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(7);
  });
  it.each(SHAPES.flatMap(([fg, bgs]) => bgs.map((bg) => [fg, bg] as const)))('shape %s on %s is at least 3:1', (fg, bg) => {
    expect(contrast(colors[fg], colors[bg])).toBeGreaterThanOrEqual(3);
  });
});

describe('sizes', () => {
  it('never sets type below 18, or lines tighter than the type', () => {
    for (const step of Object.values(type)) {
      expect(step.size).toBeGreaterThanOrEqual(18);
      expect(step.line).toBeGreaterThan(step.size);
    }
  });
  it('keeps the promised sizes', () => {
    expect(type.body.size).toBe(20);
    expect(type.button.size).toBe(22);
    expect(type.title.size).toBeGreaterThanOrEqual(32);
    expect(size.target).toBeGreaterThanOrEqual(56);
    expect(size.main).toBeGreaterThanOrEqual(64);
  });
});
