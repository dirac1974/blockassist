import { expect, it } from 'vitest';
import type { Ride } from '@blockassist/core';
import type { MoneyLine } from '../../ports';
import { amounts, change, onHold } from './moneyLines';

const line = (kind: MoneyLine['kind'], cents: number): MoneyLine => ({ id: kind, at: 0, kind, cents, rideId: null });

it('the plus and minus lines add up to what can be spent', () => {
  const lines = [line('added', 10000), line('held', 1420), line('fare_paid', 720), line('returned', 700), line('fare_earned', 1200)];
  expect(lines.map(change)).toEqual([10000, -1420, 0, 700, 1200]);
  expect(lines.reduce((sum, l) => sum + change(l), 0)).toBe(10000 - 720 + 1200);
});

it('counts only the fares that a safety report stops', () => {
  const ride = (state: Ride['state'], totalCents: number) => ({ state, quote: { totalCents } }) as Ride;
  expect(onHold([ride('safety_hold', 950), ride('panel', 1420), ride('safety_hold', 700), ride('settled', 300)])).toBe(1650);
  expect(onHold([])).toBe(0);
});

it('offers round amounts, and with something missing only those that are enough', () => {
  expect(amounts()).toEqual([2000, 5000, 10000]);
  expect(amounts(2001)).toEqual([5000, 10000]);
  expect(amounts(12345)).toEqual([15000]);
});
