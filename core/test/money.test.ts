import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RULES, choiceAmounts, formatUsd, fromBaseUnits, quoteFare, refundFor, splitFare, toBaseUnits } from '../src';

describe('formatUsd', () => {
  it.each([
    [1420, '$14.20'], [5, '$0.05'], [0, '$0.00'], [800, '$8.00'], [123456, '$1,234.56'], [100000000, '$1,000,000.00'], [-300, '-$3.00'],
  ])('%i -> %s', (cents, text) => expect(formatUsd(cents)).toBe(text));
  it('drops the cents of whole dollars only when asked', () => {
    expect(formatUsd(800, { short: true })).toBe('$8');
    expect(formatUsd(1420, { short: true })).toBe('$14.20');
    expect(formatUsd(0, { short: true })).toBe('$0');
  });
  it('refuses fractions of a cent', () => expect(() => formatUsd(1.5)).toThrow(RangeError));
});

describe('refunds', () => {
  it('conserves money for every fare and every choice, and more is never less', () => {
    const wrong: string[] = [];
    const halfSteps = [...RULES.panel.choicesBps, 1250, 3750, 6250, 8750].sort((a, b) => a - b);
    for (let fare = 1; fare <= RULES.fare.maximumCents; fare++) {
      let before = 0;
      for (const bps of halfSteps) {
        const refund = refundFor(fare, bps);
        const split = splitFare(fare, refund);
        const exact = (fare * bps) / 10_000;
        const good = split.refundCents + split.driverCents === fare && split.driverCents >= 0
          && refund >= exact && refund < exact + 1 && refund >= before;
        if (!good) wrong.push(`${fare} ${bps}`);
        before = refund;
      }
      if (before !== fare) wrong.push(`${fare} all`);
    }
    expect(wrong).toEqual([]);
  });
  it('conserves money for any share', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 25000 }), fc.integer({ min: 0, max: 10000 }), (fare, bps) => {
      const { refundCents, driverCents } = splitFare(fare, refundFor(fare, bps));
      expect(refundCents + driverCents).toBe(fare);
      expect(driverCents).toBeGreaterThanOrEqual(0);
    }));
  });
  it('refuses nonsense', () => {
    for (const [fare, bps] of [[-1, 0], [1.5, 0], [NaN, 0], [100, -1], [100, 10001], [100, 0.5]] as const) {
      expect(() => refundFor(fare, bps)).toThrow(RangeError);
    }
    expect(() => splitFare(100, 101)).toThrow(RangeError);
  });
  it('names the five choices in dollars', () => {
    expect(choiceAmounts(1600)).toEqual([
      { bps: 0, refundCents: 0, driverCents: 1600 }, { bps: 2500, refundCents: 400, driverCents: 1200 },
      { bps: 5000, refundCents: 800, driverCents: 800 }, { bps: 7500, refundCents: 1200, driverCents: 400 },
      { bps: 10000, refundCents: 1600, driverCents: 0 },
    ]);
  });
});

describe('base units', () => {
  it('are cents times 10000, both ways', () => {
    expect(toBaseUnits(1420)).toBe(14_200_000n);
    fc.assert(fc.property(fc.maxSafeNat(), (cents) => { expect(fromBaseUnits(toBaseUnits(cents))).toBe(cents); }));
  });
  it('never round', () => {
    expect(() => fromBaseUnits(1n)).toThrow(RangeError);
    expect(() => fromBaseUnits(-10_000n)).toThrow(RangeError);
    expect(() => fromBaseUnits(10n ** 30n)).toThrow(RangeError);
    expect(() => toBaseUnits(0.5)).toThrow(RangeError);
  });
});

describe('quoteFare', () => {
  it('explains a normal ride: 5 miles, 15 minutes', () => {
    // 300 + 5 * 160 (8047 m = 5.0002 miles) + 15 * 30 = 1550
    expect(quoteFare({ id: 'q', meters: 8047, seconds: 900 })).toEqual({
      id: 'q', formulaVersion: 1, totalCents: 1550, meters: 8047, seconds: 900,
      lines: [{ kind: 'base', cents: 300 }, { kind: 'distance', cents: 800 }, { kind: 'time', cents: 450 }],
    });
  });
  it('rounds to ten cents, half up', () => {
    // 1609 m = 159.97 -> 160; 600 s = 300; 610 s = 305
    expect(quoteFare({ id: 'q', meters: 1609, seconds: 610 }).lines.at(-1)).toEqual({ kind: 'rounding', cents: 5 });
    // 608 s = 304 -> 764 -> 760
    expect(quoteFare({ id: 'q', meters: 1609, seconds: 608 }).lines.at(-1)).toEqual({ kind: 'rounding', cents: -4 });
  });
  it('has a minimum', () => {
    const quote = quoteFare({ id: 'q', meters: 0, seconds: 0 });
    expect(quote.totalCents).toBe(700);
    expect(quote.lines.at(-1)).toEqual({ kind: 'minimum', cents: 400 });
  });
  it('has a maximum, on a line of its own after rounding', () => {
    // 200 miles = 321869 m -> 32000; 14404 s -> 7202; 300 + 32000 + 7202 = 39502 -> 39500 -> 25000
    const quote = quoteFare({ id: 'q', meters: 321_869, seconds: 14_404 });
    expect(quote.totalCents).toBe(25_000);
    expect(quote.lines.slice(-2)).toEqual([{ kind: 'rounding', cents: -2 }, { kind: 'maximum', cents: -14_500 }]);
  });
  it('always adds up, stays in range and never gets cheaper with distance', () => {
    fc.assert(fc.property(fc.double({ min: 0, max: 2e6, noNaN: true }), fc.double({ min: 0, max: 1e5, noNaN: true }), fc.nat(5000), (meters, seconds, more) => {
      const quote = quoteFare({ id: 'q', meters, seconds });
      expect(quote.lines.reduce((sum, l) => sum + l.cents, 0)).toBe(quote.totalCents);
      expect(quote.totalCents % RULES.fare.roundToCents).toBe(0);
      expect(quote.totalCents).toBeGreaterThanOrEqual(RULES.fare.minimumCents);
      expect(quote.totalCents).toBeLessThanOrEqual(RULES.fare.maximumCents);
      expect(quoteFare({ id: 'q', meters: meters + more, seconds }).totalCents).toBeGreaterThanOrEqual(quote.totalCents);
    }), { numRuns: 1000 });
  });
  it('refuses unknown distances instead of guessing', () => {
    expect(() => quoteFare({ id: 'q', meters: NaN, seconds: 1 })).toThrow(RangeError);
    expect(() => quoteFare({ id: 'q', meters: 1, seconds: -1 })).toThrow(RangeError);
  });
});
