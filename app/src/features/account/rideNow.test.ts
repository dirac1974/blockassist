import { describe, expect, it } from 'vitest';
import type { Ride } from '@blockassist/core';
import { justOver, stillGoing } from './rideNow';

const HOUR = 3_600_000;
const ride = (state: Ride['state'], endedAt: number | null = null) => ({ state, endedAt }) as Ride;

describe('the ride that Help talks about', () => {
  it('goes on until the driver ends it', () => {
    for (const state of ['searching', 'on_the_way', 'arrived', 'in_trip'] as const) expect(stillGoing(ride(state))).toBe(true);
    for (const state of ['ended', 'agreeing', 'panel', 'settled', 'cancelled'] as const) expect(stillGoing(ride(state, 1))).toBe(false);
  });
  it('is remembered for a day after its end, also when it is paid: the rider may still be in the car', () => {
    for (const state of ['ended', 'agreeing', 'settled'] as const) {
      expect(justOver(ride(state, 0), 23 * HOUR)).toBe(true);
      expect(justOver(ride(state, 0), 24 * HOUR)).toBe(false);
    }
    expect(justOver(ride('cancelled'), 1)).toBe(false);
  });
});
