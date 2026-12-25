import type { Place } from '@blockassist/core';
import { hex } from '@scure/base';
import { describe, expect, it } from 'vitest';
import { termsHash, termsText, type Terms } from '../../src/adapters/town/terms';
import vector from './fixtures/terms.json';

const pickup: Place = { id: 'a', name: 'Señor Peña’s Café', detail: '2075 E Flamingo Rd', at: [-115.1234, 36.1], kind: 'food' };
const dropoff: Place = { id: 'b', name: 'Desert Springs Hospital', detail: '', at: [-115.09, 36.115], kind: 'medical' };
const terms: Terms = {
  fareCents: 1420, rider: '4uQeVj5tqViQh7yWWGStvkEG1Zmhx6uasJtWCJziofM', driver: '8qbHbw2BbbTHBW1sbeqakYXVKRQM8Ne7pLK7m6CVfeR', pickup, dropoff, meters: 8123, seconds: 840,
  needs: { wheelchair: false, walker: true, doorHelp: false, serviceAnimal: false }, pickupMinutes: 7,
};
const salt = new Uint8Array(32).fill(5);
const print = (t: Terms): string => hex.encode(termsHash(salt, t));

describe('the terms of a ride', () => {
  it('give the same text and hash on both phones', () => {
    expect({ text: termsText(terms), hash: print(terms) }).toEqual({ text: vector.text, hash: vector.hash });
  });

  it('change the hash with every single thing that is agreed on', () => {
    const others: Partial<Terms>[] = [
      { fareCents: 1410 }, { rider: terms.driver }, { driver: terms.rider }, { meters: 8124 }, { seconds: 841 }, { pickupMinutes: 8 },
      { pickup: { ...pickup, at: [-115.1234, 36.1001] } }, { dropoff: { ...dropoff, name: 'Desert Springs' } }, { dropoff: { ...dropoff, detail: 'Door 2' } },
      { needs: { ...terms.needs, walker: false } }, { needs: { ...terms.needs, wheelchair: true } },
    ];
    const hashes = new Set([print(terms), ...others.map((o) => print({ ...terms, ...o }))]);
    expect(hashes.size).toBe(others.length + 1);
  });

  it('do not depend on the name this phone has for a place, and cannot do without salt', () => {
    expect(print({ ...terms, pickup: { ...pickup, id: 'x', kind: 'address' } })).toBe(print(terms));
    expect(hex.encode(termsHash(new Uint8Array(32), terms))).not.toBe(print(terms));
    expect(() => termsHash(new Uint8Array(31), terms)).toThrow(RangeError);
  });
});
