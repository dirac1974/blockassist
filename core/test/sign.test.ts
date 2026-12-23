import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SIGN_WORDS, isWeakPin, pinFromRandom, pinMatches, signWordFor } from '../src';

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
}

// A rough "how it sounds": letters that are easily misheard for each other become one, and so do all vowels.
const sound = (word: string): string => word
  .replace(/PH/g, 'F').replace(/CK|[CQKG]/g, 'K').replace(/[ZSX]/g, 'S').replace(/[TD]/g, 'T').replace(/[PB]/g, 'P').replace(/[VF]/g, 'F')
  .replace(/[MN]/g, 'N').replace(/[AEIOUY]+/g, 'A').replace(/(.)\1+/g, '$1');

describe('sign words', () => {
  it('are about 150 short plain words', () => {
    expect(SIGN_WORDS.length).toBeGreaterThanOrEqual(140);
    expect(SIGN_WORDS).toContain('HERON');
    for (const word of SIGN_WORDS) expect(word).toMatch(/^[A-Z]{4,9}$/);
  });
  it('no two look or sound alike', () => {
    const close: string[] = [];
    SIGN_WORDS.forEach((a, i) => SIGN_WORDS.slice(i + 1).forEach((b) => {
      if (distance(a, b) < 3 || distance(sound(a), sound(b)) < 2 || a.slice(0, 4) === b.slice(0, 4)) close.push(`${a} ${b}`);
    }));
    expect(close).toEqual([]);
  });
  it('are chosen by the seed, and all of them are used', () => {
    expect(signWordFor('ride-1')).toBe(signWordFor('ride-1'));
    expect(new Set(Array.from({ length: 5000 }, (_, i) => signWordFor(`ride-${i}`))).size).toBe(SIGN_WORDS.length);
  });
});

describe('PINs', () => {
  const pin = (...numbers: number[]): string => pinFromRandom(Uint8Array.from(numbers.flatMap((n) => [n >> 8, n & 255])));
  it('keep leading zeros', () => expect(pin(471)).toBe('0471'));
  it('skip easy ones', () => {
    for (const weak of ['0000', '9999', '1234', '0123', '9876', '3210', '1212', '4747']) expect(isWeakPin(weak)).toBe(true);
    for (const fine of ['4821', '1357', '1122', '0471', '1235', '8765'.replace('5', '4')]) expect(isWeakPin(fine)).toBe(false);
    expect(pin(1111, 1234, 4821)).toBe('4821');
  });
  it('every PIN has the same number of ways to come up', () => {
    const ways = new Map<string, number>();
    for (let n = 0; n < 65536; n++) {
      try { const p = pin(n); ways.set(p, (ways.get(p) ?? 0) + 1); } catch { /* skipped: weak, or above the fair limit */ }
    }
    expect(new Set(ways.values())).toEqual(new Set([6]));
    expect(ways.size).toBe(9886); // 10 equal, 14 straight runs and 90 repeated pairs are left out
  });
  it('fail loudly without enough randomness', () => {
    for (const bytes of [[], [1], [0, 0, 0, 0], [255, 255]]) expect(() => pinFromRandom(Uint8Array.from(bytes))).toThrow(RangeError);
  });
  it('32 bytes are enough in practice', () => {
    fc.assert(fc.property(fc.uint8Array({ minLength: 32, maxLength: 32 }).filter((b) => new Set(b).size > 8), (bytes) => {
      expect(pinFromRandom(bytes)).toMatch(/^\d{4}$/);
    }));
  });
  it('compare what was typed, forgiving spaces', () => {
    expect(pinMatches(' 48 21 ', '4821')).toBe(true);
    expect(pinMatches('48-21', '4821')).toBe(true);
    for (const typed of ['4822', '482', '48210', '', '482x']) expect(pinMatches(typed, '4821')).toBe(false);
  });
});
