import { describe, expect, it } from 'vitest';
import vectors from '../rules/vectors.json';
import { RULES, availableActions, nextDeadline, panelTimes, refundFor, splitFare, step, tally, toBaseUnits, viewFor } from '../src';
import type { ProblemKind, Ride, RideEvent, RideState, Role, VoteChoice } from '../src';
import { SECOND, accepts, errorOf, must, panelIn, reports, rideIn, seats } from './helpers';

const T = 1_000_000;
const PEOPLE: Role[] = ['rider', 'driver'];

describe('vectors: money', () => {
  it.each(vectors.refunds)('$fare_cents at $refund_bps', (v) => {
    expect(splitFare(v.fare_cents, refundFor(v.fare_cents, v.refund_bps))).toEqual({ refundCents: v.refund_cents, driverCents: v.driver_cents });
    expect(toBaseUnits(v.refund_cents) + toBaseUnits(v.driver_cents)).toBe(toBaseUnits(v.fare_cents));
  });
  it.each(vectors.medians)('$name', (v) => {
    const all: VoteChoice[] = [...v.votes_bps as VoteChoice[], ...Array<VoteChoice>(v.cannot_tell).fill('cannot_tell')];
    const result = tally(all);
    expect(result.ok ? result.bps : null).toBe(v.result_bps);
    expect(result.counted).toBe(v.votes_bps.length);
  });
  it.each(vectors.fallbacks)('fallback: $name', (v) => {
    let ride = rideIn('agreeing', T * SECOND, v.fare_cents);
    for (const [by, list] of [['rider', v.rider_offers_cents], ['driver', v.driver_offers_cents]] as const) {
      for (const refundCents of list) ride = must(ride, { type: 'offer', by, refundCents }, T * SECOND);
    }
    if (!v.trip_started) ride = { ...ride, startedAt: null }; // no event can lead here today, but the rule exists
    ride = must(must(ride, { type: 'ask_panel', by: 'rider' }, T * SECOND), { type: 'no_draw' }, T * SECOND);
    ride = must(ride, { type: 'tick' }, nextDeadline(ride)!);
    expect(ride.settlement).toMatchObject({ how: 'fallback', refundCents: v.refund_cents, driverCents: v.driver_cents });
  });
});

describe('vectors: clocks', () => {
  const [alone, inPanel] = [vectors.clocks.filter((v) => v.panel_phase === null), vectors.clocks.filter((v) => v.panel_phase !== null)];
  it.each(alone)('$name', (v) => {
    const at = v.entered_at * SECOND;
    let ride = rideIn(v.from as RideState, at);
    if (v.ended_by === 'timeout') ride = must(rideIn('in_trip', at - RULES.clocks.tripTimeout * SECOND), { type: 'tick' }, at);
    expect(nextDeadline(ride)).toBe(v.deadline_at * SECOND);
    expect(must(ride, { type: 'tick' }, v.deadline_at * SECOND - 1)).toBe(ride);
    const after = must(ride, { type: 'tick' }, v.deadline_at * SECOND);
    expect(after).not.toBe(ride);
    expect(after.state).toBe(v.to);
    expect(after.settlement?.refundBps ?? null).toBe(v.refund_bps);
  });

  // `to` is the outcome of the round. The app then waits like the program: for the second draw, or for the 7 days to end.
  it.each(inPanel)('$name', (v) => {
    const phase = v.panel_phase as 'seating' | 'voting';
    const first = panelIn(phase, 5, v.panel_round === 1 ? must(panelIn('seating'), { type: 'tick' }, nextDeadline(panelIn('seating'))!) : undefined);
    expect(first.problem!.panel).toMatchObject({ round: v.panel_round, phase });
    const entered = nextDeadline(first)! - (v.deadline_at - v.entered_at) * SECOND;
    expect(must(first, { type: 'tick' }, nextDeadline(first)! - 1)).toBe(first);
    expect(entered).toBe(nextDeadline(first)! - RULES.clocks[phase === 'seating' ? 'panelSeating' : 'panelVoting'] * SECOND);
    const after = must(first, { type: 'tick' }, nextDeadline(first)!);
    expect(after).toMatchObject({ state: 'panel', settlement: null, problem: { panel: v.to === 'panel' ? { round: 1, phase: 'waiting' } : { round: 1, phase: 'failed' } } });
    if (v.to === 'panel') return;
    expect(nextDeadline(after)).toBe(first.problem!.deadlineAt);
    expect(must(after, { type: 'tick' }, nextDeadline(after)!).settlement).toMatchObject({ how: 'fallback', refundBps: v.refund_bps });
  });

  it.each(vectors.trip_nobody_ended)('$name', (v) => {
    const trip = rideIn('in_trip', v.trip_started_at * SECOND);
    const by = v.by as Role;
    const event = v.event === 'report' ? reports(by) : { type: v.event, by, metersFromDropoff: null } as RideEvent;
    const result = step(trip, event, v.at * SECOND);
    expect(result.ok ? null : result.error).toBe(v.error);
    const ride = result.ok ? result.ride : must(trip, { type: 'tick' }, v.at * SECOND);
    const seconds = (ms: number | null | undefined): number | null => (ms == null ? null : ms / SECOND);
    expect({
      state: ride.state, ended_at: seconds(ride.endedAt), ended_by: ride.endedBy, deadline_at: seconds(nextDeadline(ride)),
      settled_at: seconds(ride.settlement?.at), refund_bps: ride.settlement?.refundBps ?? null,
    }).toEqual({ state: v.state, ended_at: v.ended_at, ended_by: v.ended_by, deadline_at: v.deadline_at, settled_at: v.settled_at, refund_bps: v.refund_bps });
  });

  it.each(vectors.safety_hold)('safety hold: $name', (v) => {
    const held = must(rideIn(v.reported_from as RideState, v.entered_at * SECOND), { type: 'safety_report', by: v.reported_by as Role }, v.reported_at * SECOND);
    const event = { type: v.event, by: v.by, metersFromDropoff: null } as RideEvent;
    const result = step(held, event, v.at * SECOND);
    expect(result.ok ? null : result.error).toBe(v.error);
    const ride = result.ok ? result.ride : must(held, { type: 'tick' }, v.at * SECOND);
    const seconds = (ms: number | null): number | null => (ms === null ? null : ms / SECOND);
    expect({
      state: ride.state, ended_at: seconds(ride.endedAt), ended_by: ride.endedBy, deadline_at: seconds(nextDeadline(ride)),
      rider_sees: viewFor(ride, 'rider').state, driver_sees: viewFor(ride, 'driver').state,
    }).toEqual({ state: v.state, ended_at: v.ended_at, ended_by: v.ended_by, deadline_at: v.deadline_at, rider_sees: v.rider_sees, driver_sees: v.driver_sees });
    expect(ride.held!.from).toBe(v.reported_from);
    expect(ride.settlement).toBeNull();
  });

  it('worst case: two panels that decide nothing, then the fallback', () => {
    const w = vectors.worst_case;
    const at = (s: number) => (T + s) * SECOND;
    let ride = rideIn('agreeing', at(0));
    const times: [string, number][] = [];
    while (nextDeadline(ride) !== null) {
      const { state, problem } = ride;
      times.push([state === 'agreeing' ? state : `${problem!.panel!.round} ${problem!.panel!.phase}`, nextDeadline(ride)!]);
      if (problem?.panel?.phase === 'seating') ride = must(ride, seats(5, 5 * problem.panel.round), nextDeadline(ride)! - 1);
      ride = must(ride, { type: 'tick' }, nextDeadline(ride)!);
    }
    expect(times).toEqual([
      ['agreeing', at(w.agree_closed)],
      ['0 waiting', at(w.round_0_drawn)], ['0 seating', at(w.round_0_seating_closed)], ['0 voting', at(w.round_0_voting_closed)],
      ['1 waiting', at(w.round_1_drawn)], ['1 seating', at(w.round_1_seating_closed)], ['1 voting', at(w.round_1_voting_closed)],
      ['1 failed', at(w.dispute_deadline)],
    ]);
    expect(ride.settlement).toMatchObject({ how: 'fallback', at: at(w.dispute_deadline) });
    const { clocks, panel } = RULES;
    expect(w.round_1_drawn - w.round_0_opening_closed).toBe(panel.redrawAfter);
    expect(w.round_1_opening_closed - w.round_1_voting_closed).toBe(clocks.panelOpening);
    expect(w.round_1_opening_closed).toBeLessThan(w.dispute_deadline);
    expect(panelTimes(at(0))).toEqual({ firstDraw: at(w.round_0_drawn), firstDecision: at(w.round_0_voting_closed), secondDraw: at(w.round_1_drawn), settledBy: at(w.dispute_deadline) });
  });
});

describe('vectors: who may do what', () => {
  const { states, events, people, legal } = vectors.transitions;
  const eventFor = (name: string, by: Role): RideEvent => {
    switch (name) {
      case 'driver_accepts': return { ...accepts(T * SECOND), by } as RideEvent;
      case 'start': return { type: 'pin_tried', by: by === 'rider' ? 'driver' : 'rider', matches: true } as RideEvent;
      case 'end': return { type: 'end', by, metersFromDropoff: null };
      case 'report': return reports(by);
      case 'offer': return { type: 'offer', by, refundCents: 100 };
      case 'accept_offer': return { type: 'accept_offer', by, refundCents: 355 };
      default: return { type: name, by } as RideEvent;
    }
  };
  const cases = states.flatMap((from) => events.flatMap((event) => people.map((by) => ({ from, event, by: by as Role }))));

  it('covers the full product', () => expect(cases).toHaveLength(10 * 12 * 2));

  it.each(cases)('$from, $event by $by', ({ from, event, by }) => {
    let ride = rideIn(from as RideState, T * SECOND);
    if (from === 'agreeing') for (const who of PEOPLE) ride = must(ride, { type: 'offer', by: who, refundCents: 355 }, T * SECOND);
    const now = (T + RULES.clocks.driverMayLeaveAfter) * SECOND; // searching ends after 300 s, so it gets no wait
    const when = from === 'arrived' ? now : T * SECOND;
    const expected = legal.find((l) => l.from === from && l.event === event && l.by === by);
    const result = step(ride, eventFor(event, by), when);
    if (from === 'safety_hold' && event === 'safety_report') {
      expect(result.ok).toBe(true); // see the list safety_hold
      return;
    }
    if (!expected) {
      const known = legal.some((l) => l.from === from && l.event === event);
      expect(result).toEqual({ ok: false, error: known ? 'wrong_person' : 'not_allowed_now' });
      return;
    }
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.ride.state).toBe(expected.to);
    if (expected.refund_bps !== null) expect(result.ride.settlement?.refundBps).toBe(expected.refund_bps);
    if (event === 'accept_offer') expect(result.ride.settlement).toMatchObject({ how: 'agreed', refundCents: 355, refundBps: null });
  });

  it('lists exactly the rows of ride-rules.json', () => {
    const bySomeone = (by: string): string[] => (by === 'other side' ? PEOPLE : by.split('|').filter((p) => (PEOPLE as string[]).includes(p)));
    const fromTable = RULES.transitions.flatMap((t) => t.from.split('|').flatMap((from) => bySomeone(t.by).map((by) => `${from} ${t.event} ${by} ${t.to}`)));
    expect(legal.map((l) => `${l.from} ${l.event} ${l.by} ${l.to}`).sort()).toEqual(fromTable.sort());
    expect(states).toEqual(RULES.states);
  });

  it('availableActions agrees with step, for both people in every state', () => {
    for (const { from, event, by } of cases) {
      const ride = rideIn(from as RideState, T * SECOND);
      const real = eventFor(event, by);
      const actor = (real as { by: Role }).by;
      const offered = availableActions(ride, actor, T * SECOND) as string[];
      expect([from, real.type, actor, offered.includes(real.type)]).toEqual([from, real.type, actor, errorOf(ride, real, T * SECOND) === null]);
    }
  });
});

describe('vectors: guards', () => {
  const g = vectors.guards;
  it('driver waits before leaving', () => {
    const v = g.driver_leaves_after_arriving;
    const ride = rideIn('arrived', v.arrived_at * SECOND);
    const leave: RideEvent = { type: 'cancel', by: 'driver' };
    expect(errorOf(ride, leave, v.refused_until * SECOND)).toBe(v.error);
    expect(availableActions(ride, 'driver', v.refused_until * SECOND)).not.toContain('cancel');
    expect(must(ride, leave, v.allowed_from * SECOND)).toMatchObject({ state: 'cancelled', cancelledBy: 'driver' });
  });
  it('wrong PINs lock the start, and the rider still leaves free', () => {
    const at = T * SECOND;
    let ride: Ride = rideIn('arrived', at);
    for (let i = 1; i <= g.wrong_pins.allowed; i++) {
      ride = must(ride, { type: 'pin_tried', by: 'driver', matches: false }, at);
      expect(ride).toMatchObject({ state: 'arrived', pinAttempts: i });
    }
    for (const matches of [true, false]) expect(errorOf(ride, { type: 'pin_tried', by: 'driver', matches }, at)).toBe(g.wrong_pins.error_after);
    expect(must(ride, { type: 'cancel', by: 'rider' }, at).settlement).toMatchObject({ refundCents: 1420, driverCents: 0 });
  });
  it('offers are whole cents within the fare, and only the other side accepts', () => {
    const ride = rideIn('agreeing', T * SECOND, g.offers.fare_cents);
    for (const by of PEOPLE) {
      for (const refundCents of g.offers.accepted_cents) expect(errorOf(ride, { type: 'offer', by, refundCents }, T * SECOND)).toBeNull();
      for (const refundCents of [...g.offers.refused_cents, 1.5, NaN]) expect(errorOf(ride, { type: 'offer', by, refundCents }, T * SECOND)).toBe(g.offers.error);
      expect(errorOf(ride, { type: 'accept_offer', by, refundCents: 100 }, T * SECOND)).toBe(g.accept_own_or_missing_offer_error);
      const offered = must(ride, { type: 'offer', by, refundCents: 100 }, T * SECOND);
      expect(errorOf(offered, { type: 'accept_offer', by, refundCents: 100 }, T * SECOND)).toBe(g.accept_own_or_missing_offer_error);
    }
  });
  it.each(g.report_kinds)('report $kind', ({ kind, to }) => {
    const ride = rideIn('ended', T * SECOND);
    const result = step(ride, reports('rider', { kind: kind as ProblemKind, askedCents: kind === 'lost_item' ? null : 0 }), T * SECOND);
    expect(result.ok ? result.ride.state : null).toBe(to);
  });
  it('accepting names the amount, so an offer cannot change under someone\'s thumb', () => {
    const v = g.accept_changed_offer;
    for (const [by, other] of [['rider', 'driver'], ['driver', 'rider']] as const) {
      let ride = rideIn('agreeing', T * SECOND, v.fare_cents);
      for (const refundCents of v.offers_cents) ride = must(ride, { type: 'offer', by: other, refundCents }, T * SECOND);
      for (const refundCents of [...v.refused_cents, NaN]) expect(errorOf(ride, { type: 'accept_offer', by, refundCents }, T * SECOND)).toBe(v.error);
      expect(must(ride, { type: 'accept_offer', by, refundCents: v.accepted_cents }, T * SECOND).settlement!.refundCents).toBe(v.accepted_cents);
    }
  });
  it.each(g.report_kinds.filter((k) => k.to !== null))('report $kind with no amount is a note', ({ kind }) => {
    const v = g.report_without_amount;
    const before = rideIn('ended', T * SECOND);
    const note = reports('rider', { kind: kind as ProblemKind, askedCents: null });
    const ride = must(before, note, T * SECOND + 1);
    expect(ride.state).toBe(v.to);
    expect(nextDeadline(ride) !== nextDeadline(before)).toBe(v.payout_clock_changes);
    expect(errorOf(ride, note, T * SECOND + 1)).toBe(v.second_note_error);
    expect(must(ride, reports('driver', { askedCents: 1 }), T * SECOND + 1).state).toBe(v.later_report_with_amount_to);
  });
});
