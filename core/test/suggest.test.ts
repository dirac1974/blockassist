import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RULES, suggestRefund } from '../src';
import type { Ride } from '../src';
import { SECOND, T0, must, reports, rideIn } from './helpers';

// 8000 m planned, $14.20
const ended = (more: Partial<Ride> = {}): Ride => ({ ...rideIn('ended'), ...more });

describe('suggestions', () => {
  it('has nothing to say about a normal ride', () => expect(suggestRefund(ended())).toBeNull());
  it('all back if the trip never started', () => {
    expect(suggestRefund(ended({ startedAt: null, endedMetersFromDropoff: 9000 }))).toEqual({ ruleId: 'never_started', refundCents: 1420 });
  });
  it.each([[500, null], [501, 355], [2000, 355], [2001, 710], [4001, 1065], [6001, 1420], [50_000, 1420]])('ended %i m short of 8000: %s', (meters, refundCents) => {
    expect(suggestRefund(ended({ endedMetersFromDropoff: meters }))?.refundCents ?? null).toBe(refundCents);
  });
  it('a quarter back only when more than 15 minutes late', () => {
    const promisedPickupAt = T0 - 900 * SECOND;
    expect(suggestRefund(ended({ promisedPickupAt }))).toBeNull();
    expect(suggestRefund(ended({ promisedPickupAt: promisedPickupAt - 1 }))).toEqual({ ruleId: 'very_late', refundCents: 355 });
    expect(suggestRefund(ended({ promisedPickupAt: null }))).toBeNull();
    expect(suggestRefund(ended({ arrivedAt: null }))).toBeNull();
  });
  it('uses the first rule that fits', () => {
    expect(suggestRefund(ended({ endedMetersFromDropoff: 5000, promisedPickupAt: 0 }))!.ruleId).toBe('ended_short');
  });
  it('is stored with the report, but never moves money by itself', () => {
    const ride = must(ended({ endedMetersFromDropoff: 3000 }), reports(), T0);
    expect(ride.problem!.suggestion).toEqual({ ruleId: 'ended_short', refundCents: 710 });
    expect(must(ride, { type: 'tick' }, T0 * 2).settlement).toMatchObject({ how: 'fallback', refundCents: 0 });
  });
  it('is always one of the five choices, never less than the missing share', () => {
    fc.assert(fc.property(fc.integer({ min: 501, max: 90_000 }), fc.integer({ min: 1, max: 90_000 }), (missing, planned) => {
      const { refundCents } = suggestRefund(ended({ endedMetersFromDropoff: missing, route: { points: [], meters: planned, seconds: 1, source: 'live' } }))!;
      expect(RULES.panel.choicesBps.map((b) => (1420 * b) / 10_000)).toContain(refundCents);
      expect(refundCents).toBeGreaterThanOrEqual(1420 * Math.min(1, missing / planned) - 1e-6);
    }));
  });
});
