import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RULES, availableActions, nextDeadline, step } from '../src';
import type { EpochMs, ProblemKind, Ride, RideEvent, VoteChoice } from '../src';
import { AT, HOUR, SECOND, STATES, T0, accepts, panelIn, rideIn, seats } from './helpers';

const TERMINAL = ['settled', 'cancelled', 'safety_hold'];
const isOver = (ride: Ride): boolean => TERMINAL.includes(ride.state) && !(ride.held?.from === 'in_trip' && ride.endedAt === null);
const role = fc.constantFrom('rider', 'driver');
// Offers often come from a short list, so that an accepted amount often is the one offered.
const cents = fc.oneof(fc.constantFrom(0, 355, 710), fc.integer({ min: 0, max: 1420 }), fc.constantFrom(-1, 1421, 0.5));
const kind = fc.constantFrom<ProblemKind>('wrong_place', 'very_late', 'behaviour', 'something_else', 'lost_item', 'unsafe');
const choice = fc.constantFrom<VoteChoice>(0, 2500, 5000, 7500, 10000, 'cannot_tell');
const text = fc.option(fc.string({ maxLength: 20 }), { nil: null });

// `by` is random too, so impossible senders are part of every run. Events that end a ride are rare, so runs get deep.
const often = <T>(weight: number, arbitrary: fc.Arbitrary<T>): { weight: number; arbitrary: fc.Arbitrary<unknown> } => ({ weight, arbitrary });
const anyEvent = fc.oneof(
  often(3, role.map((by) => ({ ...accepts(T0), by }))),
  often(3, role.map((by) => ({ type: 'driver_arrives', by }))),
  often(3, fc.record({ type: fc.constant('pin_tried'), by: role, matches: fc.boolean() })),
  often(3, fc.record({ type: fc.constant('end'), by: role, metersFromDropoff: fc.option(fc.double().filter((x) => !Object.is(x, -0)), { nil: null }) })),
  often(1, role.map((by) => ({ type: 'cancel', by }))),
  often(1, role.map((by) => ({ type: 'all_good', by }))),
  often(3, fc.record({ type: fc.constant('report'), by: role, kind, askedCents: fc.option(cents, { nil: null }), statement: text })),
  often(2, fc.record({ type: fc.constant('statement'), by: role, text: fc.string({ maxLength: 20 }) })),
  often(3, fc.record({ type: fc.constant('offer'), by: role, refundCents: fc.oneof(fc.constantFrom(0, 355), cents) })),
  often(3, fc.record({ type: fc.constant('accept_offer'), by: role, refundCents: fc.constantFrom(0, 355, 710) })),
  often(1, role.map((by) => ({ type: 'concede', by }))),
  often(3, role.map((by) => ({ type: 'ask_panel', by }))),
  often(4, fc.record({ n: fc.constantFrom(5, 5, 5, 4, 3, 2, 0, 6), from: fc.constantFrom(0, 5) }).map(({ n, from }) => seats(n, from))),
  often(1, fc.constant({ type: 'no_draw' })),
  often(12, fc.record({ type: fc.constant('vote'), reviewerId: fc.integer({ min: 0, max: 9 }).map((i) => `n${i}`), choice, reason: text })),
  often(1, fc.integer({ min: 0, max: 9 }).map((i) => ({ type: 'recuse', reviewerId: `n${i}` }))),
  often(1, role.map((by) => ({ type: 'safety_report', by }))),
  often(1, fc.constant({ type: 'tick' })),
) as fc.Arbitrary<RideEvent>;

const TO_DEADLINE = -1;
const wait = fc.oneof({ weight: 8, arbitrary: fc.nat(60 * SECOND) }, { weight: 2, arbitrary: fc.nat(3 * HOUR) }, { weight: 1, arbitrary: fc.nat(60 * HOUR) }, { weight: 1, arbitrary: fc.constant(TO_DEADLINE) });

// Each move offers several events and the first legal one is used, so runs get deep instead of being refused forever.
const move = fc.record({ wait, tries: fc.array(anyEvent, { minLength: 1, maxLength: 12 }) });

const START = { searching: rideIn('searching'), in_trip: rideIn('in_trip'), ended: rideIn('ended'), agreeing: rideIn('agreeing'), panel: rideIn('panel'), seating: panelIn('seating'), voting: panelIn('voting') };
const startIn = fc.constantFrom<keyof typeof START>('searching', 'searching', 'in_trip', 'ended', 'agreeing', 'panel', 'seating', 'voting');

function play(start: keyof typeof START, moves: { wait: number; tries: RideEvent[] }[], each: (before: Ride, after: Ride, now: EpochMs) => void): { ride: Ride; now: EpochMs } {
  let ride = START[start];
  let now = start === 'seating' ? T0 + AT.draw * HOUR : start === 'voting' ? T0 + AT.votes * HOUR : T0;
  each(ride, ride, now);
  for (const { wait: ms, tries } of moves) {
    now = ms === TO_DEADLINE ? nextDeadline(ride) ?? now : now + ms;
    for (const event of tries) {
      const result = step(ride, event, now);
      if (!result.ok) continue;
      each(ride, result.ride, now);
      ride = result.ride;
      break;
    }
  }
  return { ride, now };
}

const reached = new Set<string>();
const settledHow = new Set<string>();

describe('any sequence of events', () => {
  it('keeps money, time and storage right, and ends by the dispute deadline', () => {
    fc.assert(fc.property(startIn, fc.array(move, { maxLength: 40 }), (start, moves) => {
      const check = (before: Ride, after: Ride, now: EpochMs): void => {
        reached.add(after.state);
        expect(JSON.parse(JSON.stringify(after))).toStrictEqual(after);
        expect(after.settlement === null).toBe(!['settled', 'cancelled'].includes(after.state));
        expect(nextDeadline(after) === null).toBe(isOver(after));
        expect(after.held !== null).toBe(after.state === 'safety_hold');
        if (TERMINAL.includes(before.state)) expect([after.state, after.settlement]).toEqual([before.state, before.settlement]);
        if (isOver(before) && !before.held) expect(after).toBe(before);
        if (after.stateDeadlineAt !== null) expect(after.stateDeadlineAt).toBeGreaterThan(now);
        if (after.settlement) {
          settledHow.add(after.settlement.how);
          expect(after.settlement.refundCents + after.settlement.driverCents).toBe(after.quote.totalCents);
          expect(after.settlement.refundCents).toBeGreaterThanOrEqual(0);
          expect(after.settlement.driverCents).toBeGreaterThanOrEqual(0);
          expect(after.settlement.at).toBeLessThanOrEqual(now);
          expect('concededBy' in after.settlement).toBe(after.settlement.how === 'conceded');
        }
        if (after.problem?.panel) {
          expect(['agreeing', 'panel', 'settled']).toContain(after.state);
          expect(['lost_item', 'unsafe']).not.toContain(after.problem.kind);
          expect(after.problem.askedCents).not.toBeNull();
          expect(after.problem.panel.round).toBeLessThanOrEqual(RULES.panel.maxRedraws);
        }
      };
      const { ride } = play(start, moves, check);
      const last = step(ride, { type: 'tick' }, T0 + 100_000 * HOUR);
      expect(last.ok && isOver(last.ride)).toBe(true);
      if (!last.ok) return;
      check(ride, last.ride, T0 + 100_000 * HOUR);
      const { settlement, problem } = last.ride;
      if (settlement && problem) expect(settlement.at).toBeLessThanOrEqual(problem.deadlineAt);
      expect(availableActions(last.ride, 'rider', T0 + 100_000 * HOUR)).toEqual(last.ride.held ? ['safety_report'] : []);
    }), { numRuns: 4000 });
    // Guards the test itself: these runs must really visit everything.
    expect([...reached].sort()).toEqual([...STATES].sort());
    expect([...settledHow].sort()).toEqual(['agreed', 'all_good', 'auto', 'cancelled', 'conceded', 'fallback', 'panel']);
  }, 60_000);

  it('gives the same result whether the clock is checked often or once', () => {
    fc.assert(fc.property(startIn, fc.array(move, { maxLength: 25 }), fc.array(fc.nat(400 * HOUR), { maxLength: 10 }), (start, moves, checks) => {
      const { ride, now } = play(start, moves, () => {});
      const end = now + 400 * HOUR;
      let often = ride;
      for (const later of [...checks].sort((a, b) => a - b)) {
        const result = step(often, { type: 'tick' }, now + later);
        if (result.ok) often = result.ride;
      }
      expect(step(often, { type: 'tick' }, end)).toEqual(step(ride, { type: 'tick' }, end));
    }), { numRuns: 500 });
  }, 60_000);
});
