import { describe, expect, it } from 'vitest';
import { BASE_UNITS_PER_CENT, centsToUsdcBase, usdcBaseToCents } from '../money';

describe('centsToUsdcBase', () => {
  it('converts cents to 6-decimal base units', () => {
    expect(centsToUsdcBase(0)).toBe(0n);
    expect(centsToUsdcBase(1)).toBe(10_000n);
    expect(centsToUsdcBase(1500)).toBe(15_000_000n);
    expect(centsToUsdcBase(Number.MAX_SAFE_INTEGER)).toBe(BigInt(Number.MAX_SAFE_INTEGER) * BASE_UNITS_PER_CENT);
  });
  it('rejects fractional, negative, unsafe and non-finite input', () => {
    expect(() => centsToUsdcBase(1.5)).toThrow(RangeError);
    expect(() => centsToUsdcBase(0.1 + 0.2)).toThrow(RangeError);
    expect(() => centsToUsdcBase(-1)).toThrow(RangeError);
    expect(() => centsToUsdcBase(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => centsToUsdcBase(Number.NaN)).toThrow(RangeError);
    expect(() => centsToUsdcBase(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('usdcBaseToCents', () => {
  it('is the exact inverse', () => {
    for (const c of [0, 1, 99, 1500, 123_456_789]) expect(usdcBaseToCents(centsToUsdcBase(c))).toBe(c);
  });
  it('rejects sub-cent, negative and overflowing amounts', () => {
    expect(() => usdcBaseToCents(1n)).toThrow(RangeError);
    expect(() => usdcBaseToCents(-10_000n)).toThrow(RangeError);
    expect(() => usdcBaseToCents((BigInt(Number.MAX_SAFE_INTEGER) + 1n) * BASE_UNITS_PER_CENT)).toThrow(RangeError);
  });
});
