import { describe, expect, it } from 'vitest';
import type { Ride } from '@blockassist/core';
import { inTheCar, stillGoing } from './rideNow';

const ride = (state: Ride['state'], more: Partial<Ride> = {}) => ({ state, endedAt: null, ...more }) as Ride;
const heldFrom = (from: Ride['state'], endedAt: number | null = null) => ride('safety_hold', { held: { from, at: 1 }, endedAt } as Partial<Ride>);

describe('the ride that Help talks about', () => {
  it('goes on after a safety report during the trip, until the trip has ended', () => {
    for (const going of [ride('in_trip'), heldFrom('in_trip')]) expect([stillGoing(going), inTheCar(going)]).toEqual([true, true]);
    for (const over of [ride('ended', { endedAt: 2 }), heldFrom('in_trip', 2), heldFrom('ended', 2)]) expect([stillGoing(over), inTheCar(over)]).toEqual([false, false]);
  });
  it('is not in the car before the trip, and a report then ends it', () => {
    for (const state of ['on_the_way', 'arrived'] as const) {
      expect([stillGoing(ride(state)), inTheCar(ride(state))]).toEqual([true, false]);
      expect(stillGoing(heldFrom(state))).toBe(false);
    }
  });
  it('knows holds saved before there was a note of when they came', () => {
    expect(stillGoing(ride('safety_hold'))).toBe(false);
  });
});
