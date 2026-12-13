import { describe, expect, it } from 'vitest';
import { assertU64, baseToUsd, U64_MAX, usdToBase } from '../src/index.js';

describe('money', () => {
  it('usdToBase parses decimal strings exactly', () => {
    expect(usdToBase('0')).toBe(0n);
    expect(usdToBase('1')).toBe(1_000_000n);
    expect(usdToBase('12.34')).toBe(12_340_000n);
    expect(usdToBase('0.000001')).toBe(1n);
    expect(usdToBase('50')).toBe(50_000_000n);
    expect(usdToBase('18446744073709.551615')).toBe(U64_MAX);
    expect(usdToBase(' 7.5 ')).toBe(7_500_000n);
    expect(usdToBase(25)).toBe(25_000_000n);
    expect(usdToBase('-1.5')).toBe(-1_500_000n);
  });

  it('usdToBase rejects floats, excess precision and junk', () => {
    expect(() => usdToBase(0.1)).toThrow();
    expect(() => usdToBase('0.0000001')).toThrow();
    expect(() => usdToBase('1e6')).toThrow();
    expect(() => usdToBase('$1')).toThrow();
    expect(() => usdToBase('')).toThrow();
  });

  it('baseToUsd formats without floats', () => {
    expect(baseToUsd(0n)).toBe('0.00');
    expect(baseToUsd(1n)).toBe('0.000001');
    expect(baseToUsd(12_340_000n)).toBe('12.34');
    expect(baseToUsd(12_000_000n, 0)).toBe('12');
    expect(baseToUsd(-1_500_000n)).toBe('-1.50');
    expect(baseToUsd(U64_MAX)).toBe('18446744073709.551615');
  });

  it('round-trips', () => {
    for (const v of [0n, 1n, 999_999n, 1_000_000n, 123_456_789n, 50_000_000n, U64_MAX]) {
      expect(usdToBase(baseToUsd(v))).toBe(v);
    }
    for (const s of ['0.01', '1.10', '99.999999', '100.00']) expect(baseToUsd(usdToBase(s))).toBe(s);
  });

  it('assertU64 bounds', () => {
    expect(assertU64(U64_MAX)).toBe(U64_MAX);
    expect(() => assertU64(-1n)).toThrow();
    expect(() => assertU64(U64_MAX + 1n)).toThrow();
  });
});
