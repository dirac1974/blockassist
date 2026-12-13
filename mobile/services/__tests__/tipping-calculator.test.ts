import { describe, it, expect } from 'vitest';
import {
  Destination,
  POPULAR_DESTINATIONS,
  TIPPING_GUIDE,
  destinationsByTag,
  parseDecimalInput,
  parseQuantityInput,
  round2,
  suggestTips,
} from '../tourist-mode';

describe('suggestTips', () => {
  it('returns percent-based suggestion for a $100 order', () => {
    const sugg = suggestTips(TIPPING_GUIDE, 100, 1);
    const server = sugg.find((s) => s.service === 'Restaurant server');
    expect(server).toBeDefined();
    expect(server!.low).toBe(18);
    expect(server!.high).toBe(22);
    expect(server!.mid).toBe(20);
    expect(server!.mode).toBe('percent');
  });

  it('multiplies flat tips by quantity', () => {
    const sugg = suggestTips(TIPPING_GUIDE, 0, 4);
    const bartender = sugg.find((s) => s.service === 'Bartender');
    expect(bartender).toBeDefined();
    expect(bartender!.low).toBe(4); // $1 × 4 drinks
    expect(bartender!.high).toBe(8);
    expect(bartender!.mid).toBe(6);
    expect(bartender!.mode).toBe('flat');
    expect(bartender!.unit).toBe('drink');
  });

  it('rounds to two decimal places', () => {
    const sugg = suggestTips(TIPPING_GUIDE, 33.33, 1);
    const server = sugg.find((s) => s.service === 'Restaurant server')!;
    // 18% of 33.33 = 5.9994 → 6.00
    expect(server.low).toBe(6.0);
    expect(server.high).toBe(7.33);
  });

  it('rejects negative order amounts (treats as 0)', () => {
    const sugg = suggestTips(TIPPING_GUIDE, -50, 1);
    const server = sugg.find((s) => s.service === 'Restaurant server')!;
    expect(server.low).toBe(0);
    expect(server.high).toBe(0);
  });

  it('treats quantity < 1 as 1', () => {
    const sugg = suggestTips(TIPPING_GUIDE, 0, 0);
    const bartender = sugg.find((s) => s.service === 'Bartender')!;
    expect(bartender.low).toBe(1);
    expect(bartender.high).toBe(2);
  });
});

describe('destinationsByTag', () => {
  it('returns all destinations when no filters provided', () => {
    expect(destinationsByTag([])).toHaveLength(POPULAR_DESTINATIONS.length);
  });

  it('filters by single tag', () => {
    const family = destinationsByTag(['family-friendly']);
    expect(family.length).toBeGreaterThan(0);
    expect(family.every((d) => d.tags?.includes('family-friendly'))).toBe(true);
  });

  it('intersects multiple tags (ALL semantics)', () => {
    const both = destinationsByTag(['24-hour', 'outdoor']);
    expect(both.every((d) => d.tags?.includes('24-hour') && d.tags?.includes('outdoor'))).toBe(true);
  });

  it('returns nightlife results that include Fremont', () => {
    const nl = destinationsByTag(['nightlife']);
    expect(nl.map((d) => d.id)).toContain('d-fremont-st');
  });

  it('returns 24-hour results that include airport rideshare', () => {
    const tf = destinationsByTag(['24-hour']);
    expect(tf.map((d) => d.id)).toContain('d-rideshare');
    expect(tf.map((d) => d.id)).toContain('d-fremont-st');
  });

  it('does not filter destinations without tags', () => {
    const custom: Destination[] = [
      { id: 'd-test', name: 'X', category: 'attraction', blurb: '...' },
    ];
    expect(destinationsByTag(['outdoor'], custom)).toHaveLength(0);
  });
});

describe('round2', () => {
  it('rounds float halves the way they are written', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.675)).toBe(2.68);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(10)).toBe(10);
  });
});

describe('parseDecimalInput', () => {
  it('accepts dot and comma decimals', () => {
    expect(parseDecimalInput('12.50')).toBe(12.5);
    expect(parseDecimalInput('12,50')).toBe(12.5);
    expect(parseDecimalInput(' 100 ')).toBe(100);
    expect(parseDecimalInput('.5')).toBe(0.5);
  });
  it('rejects garbage, negatives and thousands separators', () => {
    expect(parseDecimalInput('')).toBeNull();
    expect(parseDecimalInput('abc')).toBeNull();
    expect(parseDecimalInput('-5')).toBeNull();
    expect(parseDecimalInput('1,000.50')).toBeNull();
    expect(parseDecimalInput('12.5.1')).toBeNull();
  });
});

describe('parseQuantityInput', () => {
  it('accepts whole numbers >= 1', () => {
    expect(parseQuantityInput('3')).toEqual({ ok: true, value: 3 });
  });
  it('rejects 0 and negatives with a message', () => {
    const zero = parseQuantityInput('0');
    expect(zero.ok).toBe(false);
    if (!zero.ok) expect(zero.error).toMatch(/1 or more/);
    expect(parseQuantityInput('-2').ok).toBe(false);
  });
  it('rejects empty, decimals and letters', () => {
    expect(parseQuantityInput('').ok).toBe(false);
    expect(parseQuantityInput('1.5').ok).toBe(false);
    expect(parseQuantityInput('two').ok).toBe(false);
  });
});
