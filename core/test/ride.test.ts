import { describe, expect, it } from 'vitest';
import { availableActions, clockMs, newRide, nextDeadline, step, viewFor } from '../src';
import type { Ride, RideEvent } from '../src';
import { AT, DRIVER, HOUR, SECOND, STATES, T0, accepts, booked, errorOf, must, panelIn, reports, rideIn, seats, votes } from './helpers';

const tick: RideEvent = { type: 'tick' };

describe('a normal ride', () => {
  it('goes from booking to payment and records every time', () => {
    let ride = booked();
    expect(ride).toMatchObject({ state: 'searching', bookedAt: T0, driver: null, settlement: null, problem: null });
    ride = must(ride, accepts(T0 + 10 * SECOND), T0 + 10 * SECOND);
    expect(ride).toMatchObject({ state: 'on_the_way', driver: DRIVER, signWord: 'HERON', acceptedAt: T0 + 10 * SECOND, promisedPickupAt: T0 + 310 * SECOND });
    ride = must(ride, { type: 'driver_arrives', by: 'driver' }, T0 + 300 * SECOND);
    ride = must(ride, { type: 'pin_tried', by: 'driver', matches: false }, T0 + 340 * SECOND);
    ride = must(ride, { type: 'pin_tried', by: 'driver', matches: true }, T0 + 350 * SECOND);
    expect(ride).toMatchObject({ state: 'in_trip', pinAttempts: 1, arrivedAt: T0 + 300 * SECOND, startedAt: T0 + 350 * SECOND });
    ride = must(ride, { type: 'end', by: 'driver', metersFromDropoff: 12 }, T0 + HOUR);
    expect(ride).toMatchObject({ state: 'ended', endedBy: 'person', endedAt: T0 + HOUR, endedMetersFromDropoff: 12 });
    ride = must(ride, { type: 'all_good', by: 'rider' }, T0 + HOUR + 1);
    expect(ride).toMatchObject({ state: 'settled', stateDeadlineAt: null });
    expect(ride.settlement).toStrictEqual({ how: 'all_good', refundBps: 0, refundCents: 0, driverCents: 1420, at: T0 + HOUR + 1 });
  });
  it('does not keep a distance that makes no sense', () => {
    for (const metersFromDropoff of [NaN, Infinity, -5, null]) {
      expect(must(rideIn('in_trip'), { type: 'end', by: 'rider', metersFromDropoff }, T0).endedMetersFromDropoff).toBeNull();
    }
  });
  it('refuses a fare that cannot be held', () => {
    for (const cents of [0, -1, 25_001, 10.5]) expect(() => booked(cents)).toThrow(RangeError);
  });
  it('does not pick up extra fields from its input', () => {
    const { id, pickup, dropoff, route, quote, needs, rider } = booked();
    expect(newRide({ id, pickup, dropoff, route, quote, needs, rider, state: 'settled' } as never, T0)).toEqual(booked());
  });
});

describe('the clock', () => {
  it('applies every passed deadline, each at its own time', () => {
    const started = rideIn('in_trip');
    const ride = must(started, tick, T0 + 10_000 * HOUR);
    const endedAt = T0 + clockMs('tripTimeout');
    expect(ride).toMatchObject({ state: 'settled', endedBy: 'timeout', endedAt });
    expect(ride.settlement).toMatchObject({ how: 'auto', at: endedAt + clockMs('payoutAfterEndedByTimeout') });
  });
  it('takes an unanswered report through two empty panels to the fallback', () => {
    const ride = must(rideIn('agreeing'), tick, T0 + 10_000 * HOUR);
    expect(ride.settlement).toMatchObject({ how: 'fallback', refundCents: 0, at: T0 + AT.last * HOUR });
    expect(ride.problem!.panel).toMatchObject({ round: 1, phase: 'closed' });
  });
  it('comes first when an event is late', () => {
    const ended = rideIn('ended');
    const due = nextDeadline(ended)!;
    expect(errorOf(ended, reports(), due - 1)).toBeNull();
    expect(errorOf(ended, reports(), due)).toBe('not_allowed_now');
    expect(errorOf(ended, { type: 'safety_report', by: 'rider' }, due)).toBe('not_allowed_now');
    expect(availableActions(ended, 'rider', due)).toEqual([]);
    // Too late to accept a trip-ending offer: the ride is already with the panel.
    const offered = must(rideIn('agreeing'), { type: 'offer', by: 'driver', refundCents: 100 }, T0);
    expect(errorOf(offered, { type: 'accept_offer', by: 'rider', refundCents: 100 }, T0 + 24 * HOUR)).toBe('not_allowed_now');
  });
  it('lets a late event act on what the ride has become', () => {
    const ride = must(rideIn('in_trip'), { type: 'all_good', by: 'rider' }, T0 + 13 * HOUR);
    expect(ride).toMatchObject({ endedBy: 'timeout', endedAt: T0 + 12 * HOUR, settlement: { how: 'all_good', at: T0 + 13 * HOUR } });
  });
  it('says who cancelled', () => {
    expect(must(booked(), tick, T0 + 300 * SECOND).cancelledBy).toBe('clock');
    expect(rideIn('cancelled').cancelledBy).toBe('rider');
  });
});

describe('agreeing', () => {
  it('starts from what the reporter said', () => {
    const ride = must(rideIn('ended'), reports('driver', { kind: 'damage_or_mess', askedCents: 0, statement: '  Wet seat ' }), T0 + HOUR);
    expect(ride.problem).toStrictEqual({
      kind: 'damage_or_mess', reportedBy: 'driver', reportedAt: T0 + HOUR, askedCents: 0,
      statement: { rider: null, driver: 'Wet seat' }, statementAt: { rider: null, driver: T0 + HOUR }, suggestion: null, offers: [], panel: null, deadlineAt: T0 + 169 * HOUR,
    });
  });
  it('refuses an impossible amount', () => {
    for (const askedCents of [-1, 1421, 0.5]) expect(errorOf(rideIn('ended'), reports('rider', { askedCents }), T0)).toBe('invalid_amount');
  });
  it('does not treat what someone asked for as a signed offer', () => {
    const ride = must(rideIn('ended'), reports('driver', { askedCents: 700 }), T0);
    expect(errorOf(ride, { type: 'accept_offer', by: 'rider', refundCents: 700 }, T0)).toBe('not_allowed_now');
    expect(must(must(ride, { type: 'ask_panel', by: 'rider' }, T0), tick, T0 + AT.last * HOUR).settlement).toMatchObject({ how: 'fallback', refundCents: 0 });
  });
  it('accepts the latest offer of the other side', () => {
    let ride = rideIn('agreeing');
    for (const [by, refundCents] of [['driver', 300], ['driver', 200], ['rider', 900]] as const) ride = must(ride, { type: 'offer', by, refundCents }, T0);
    expect(must(ride, { type: 'accept_offer', by: 'rider', refundCents: 200 }, T0 + 5).settlement).toStrictEqual({ how: 'agreed', refundBps: null, refundCents: 200, driverCents: 1220, at: T0 + 5 });
    expect(must(ride, { type: 'accept_offer', by: 'driver', refundCents: 900 }, T0).settlement).toMatchObject({ refundCents: 900, driverCents: 520 });
  });
  it('knows when each side last wrote something', () => {
    let ride = must(rideIn('ended'), reports('rider'), T0 + 1);
    ride = must(ride, { type: 'statement', by: 'driver', text: 'Sorry' }, T0 + 2);
    expect(ride.problem!.statementAt).toEqual({ rider: T0 + 1, driver: T0 + 2 });
    ride = must(ride, { type: 'statement', by: 'driver', text: 'Really sorry' }, T0 + 3);
    ride = must(ride, { type: 'statement', by: 'rider', text: '  ' }, T0 + 4);
    expect(ride.problem!.statementAt).toEqual({ rider: null, driver: T0 + 3 });
    expect(must(ride, { type: 'safety_report', by: 'rider' }, T0 + 5).problem!.statementAt).toEqual({ rider: null, driver: T0 + 3 });
    expect(must(rideIn('ended'), reports('rider', { statement: null }), T0).problem!.statementAt).toEqual({ rider: null, driver: null });
  });
  it('goes on with a ride saved before those times were kept', () => {
    const ride = rideIn('agreeing');
    const { statementAt: _, ...old } = ride.problem!;
    const saved = { ...ride, problem: old } as Ride;
    expect(must(saved, { type: 'statement', by: 'driver', text: 'Sorry' }, T0 + 2).problem!.statementAt).toEqual({ rider: null, driver: T0 + 2 });
    expect(must(saved, { type: 'safety_report', by: 'driver' }, T0 + 2).problem!.statementAt).toEqual({ rider: null, driver: null });
  });
  it('lets both sides use their own words until voting starts', () => {
    let ride = must(rideIn('agreeing'), { type: 'statement', by: 'driver', text: 'The road was closed' }, T0);
    ride = must(ride, { type: 'ask_panel', by: 'driver' }, T0);
    ride = must(ride, { type: 'statement', by: 'rider', text: ' ' }, T0);
    expect(ride.problem!.statement).toEqual({ rider: null, driver: 'The road was closed' });
    ride = must(ride, tick, T0 + AT.draw * HOUR);
    ride = must(ride, seats(5), T0 + AT.draw * HOUR);
    expect(errorOf(ride, { type: 'statement', by: 'rider', text: 'Wait' }, T0 + AT.votes * HOUR - 1)).toBeNull();
    expect(errorOf(ride, { type: 'statement', by: 'rider', text: 'Wait' }, T0 + AT.votes * HOUR)).toBe('not_allowed_now');
    expect(errorOf(rideIn('ended'), { type: 'statement', by: 'rider', text: 'Hello' }, T0)).toBe('not_allowed_now');
  });
});

describe.each(['lost_item', 'car_condition', 'damage_or_mess', 'something_else'] as const)('a note: %s with no amount', (kind) => {
  const lost = (): Ride => must(rideIn('ended'), reports('rider', { kind, askedCents: null, statement: 'Blue umbrella' }), T0 + HOUR);
  it('is a message that does not hold up the payment', () => {
    let ride = lost();
    expect(ride.state).toBe('ended');
    expect(nextDeadline(ride)).toBe(nextDeadline(rideIn('ended')));
    ride = must(ride, { type: 'statement', by: 'driver', text: 'I have it' }, T0 + 2 * HOUR);
    expect(ride.problem!.statement).toEqual({ rider: 'Blue umbrella', driver: 'I have it' });
    expect(must(ride, tick, nextDeadline(ride)!).settlement).toMatchObject({ how: 'auto', refundCents: 0 });
    expect(must(ride, { type: 'all_good', by: 'rider' }, T0 + 3 * HOUR).state).toBe('settled');
  });
  it('never reaches offers or a panel', () => {
    expect(errorOf(lost(), { type: 'ask_panel', by: 'rider' }, T0 + HOUR)).toBe('not_allowed_now');
    expect(errorOf(lost(), { type: 'accept_offer', by: 'rider', refundCents: 0 }, T0 + HOUR)).toBe('not_allowed_now');
    expect(errorOf(lost(), { type: 'offer', by: 'driver', refundCents: 1 }, T0 + HOUR)).toBe('not_allowed_now');
  });
  it('is left once: after that, both use statements', () => {
    expect(errorOf(lost(), reports('driver', { kind, askedCents: null }), T0 + HOUR)).toBe('not_allowed_now');
  });
  it('carries no suggestion about money', () => {
    const short: Ride = { ...rideIn('ended'), endedMetersFromDropoff: 5000 };
    expect(must(short, reports('rider', { kind, askedCents: null }), T0).problem!.suggestion).toBeNull();
    expect(errorOf(short, reports('rider', { kind: 'lost_item', askedCents: 0 }), T0)).toBe('invalid_amount');
  });
  it('does not stop a real problem from being reported', () => {
    expect(must(lost(), reports(), T0 + 2 * HOUR)).toMatchObject({ state: 'agreeing', problem: { kind: 'wrong_place', deadlineAt: T0 + 170 * HOUR } });
  });
});

describe('the panel', () => {
  const V = T0 + AT.votes * HOUR; // when the first votes can come
  const cast = (ride: Ride, list: Parameters<typeof votes>[1][], now = V, from = 0): Ride => list.reduce((r, choice, i) => must(r, votes(from + i, choice), now), ride);
  const panelOf = (ride: Ride) => ride.problem!.panel!;

  it('is drawn 25 hours after the report, whether a side asked early or nobody did', () => {
    const waiting = { round: 0, phase: 'waiting', phaseEndsAt: T0 + AT.draw * HOUR, seats: [] };
    expect(panelOf(must(rideIn('agreeing'), { type: 'ask_panel', by: 'rider' }, T0 + HOUR))).toEqual(waiting);
    expect(panelOf(must(rideIn('agreeing'), tick, T0 + 24 * HOUR))).toEqual(waiting);
    expect(panelOf(must(rideIn('agreeing'), tick, T0 + AT.draw * HOUR))).toEqual({ round: 0, phase: 'seating', phaseEndsAt: V, seats: [] });
  });
  it('gives out the seats when the time to say yes is over, not before', () => {
    const chosen = must(panelIn('seating'), seats(5), T0 + 26 * HOUR);
    expect(panelOf(chosen)).toMatchObject({ phase: 'seating', phaseEndsAt: V });
    expect(errorOf(chosen, votes(0, 0), V - 1)).toBe('not_allowed_now');
    expect(errorOf(chosen, seats(5), V - 1)).toBe('not_allowed_now');
    expect(panelOf(must(chosen, tick, V))).toMatchObject({ phase: 'voting', phaseEndsAt: T0 + AT.votesEnd * HOUR });
  });
  it('decides once everyone has answered', () => {
    const ride = cast(panelIn('voting'), [10000, 2500, 'cannot_tell', 2500, 5000], V + HOUR);
    expect(ride.settlement).toStrictEqual({
      how: 'panel', refundBps: 3750, refundCents: 533, driverCents: 887, at: V + HOUR, votes: [2500, 2500, 5000, 10000, 'cannot_tell'],
    });
    expect(panelOf(ride)).toMatchObject({ phase: 'closed', phaseEndsAt: V + HOUR });
  });
  it('decides at the deadline with whoever answered', () => {
    const ride = cast(panelIn('voting'), [0, 5000, 10000]);
    expect(ride.state).toBe('panel');
    expect(must(ride, tick, V + 48 * HOUR).settlement).toMatchObject({ how: 'panel', refundBps: 5000, at: V + 48 * HOUR });
  });
  it('stops waiting when a decision has become impossible, but the second draw is not earlier for it', () => {
    const ride = cast(panelIn('voting'), ['cannot_tell', 'cannot_tell', 'cannot_tell'], V + HOUR);
    expect(panelOf(ride)).toEqual({ round: 1, phase: 'waiting', phaseEndsAt: T0 + AT.redraw * HOUR, seats: [] });
  });
  it('gives up after one redraw, waits for the end of the 7 days and pays what the driver had offered', () => {
    let ride = must(must(rideIn('agreeing'), { type: 'offer', by: 'driver', refundCents: 355 }, T0), { type: 'ask_panel', by: 'rider' }, T0);
    ride = must(panelIn('voting', 5, ride), tick, T0 + AT.votesEnd * HOUR);
    expect(panelOf(ride)).toMatchObject({ round: 1, phase: 'waiting' });
    ride = panelIn('voting', 4, ride);
    expect(panelOf(ride)).toMatchObject({ round: 1, phase: 'voting', phaseEndsAt: T0 + AT.votesAgainEnd * HOUR });
    ride = must(ride, tick, T0 + AT.votesAgainEnd * HOUR);
    expect(panelOf(ride)).toMatchObject({ round: 1, phase: 'failed', phaseEndsAt: T0 + AT.last * HOUR });
    expect(errorOf(ride, seats(5), T0 + AT.votesAgainEnd * HOUR)).toBe('not_allowed_now');
    expect(must(ride, tick, T0 + AT.last * HOUR).settlement).toStrictEqual({ how: 'fallback', refundBps: null, refundCents: 355, driverCents: 1065, at: T0 + AT.last * HOUR });
  });
  it('can decide in the second round', () => {
    const second = panelIn('voting', 3, must(panelIn('seating'), tick, V));
    expect(cast(second, [2500, 2500, 0], T0 + AT.votesAgain * HOUR, 5).settlement).toMatchObject({ how: 'panel', refundBps: 2500, at: T0 + AT.votesAgain * HOUR });
  });
  it('goes on without someone who steps aside, while enough are left', () => {
    let ride = must(panelIn('voting', 4), { type: 'recuse', reviewerId: 'n0' }, V);
    expect(panelOf(ride).seats.map((s) => s.reviewerId)).toEqual(['n1', 'n2', 'n3']);
    expect(errorOf(ride, votes(0, 0), V)).toBe('not_on_panel');
    ride = must(ride, { type: 'recuse', reviewerId: 'n1' }, V);
    expect(panelOf(ride)).toMatchObject({ round: 1, phase: 'waiting' });
  });
  it.each([0, 1, 2])('seats nobody when only %i said yes', (n) => {
    const ride = must(must(panelIn('seating'), seats(n), T0 + 26 * HOUR), tick, V);
    expect(panelOf(ride)).toEqual({ round: 1, phase: 'waiting', phaseEndsAt: T0 + AT.redraw * HOUR, seats: [] });
  });
  it('is not drawn from lists that are too short, not even a second time', () => {
    const noDraw: RideEvent = { type: 'no_draw' };
    for (const ride of [rideIn('panel'), panelIn('seating')]) {
      const failed = must(ride, noDraw, T0 + AT.draw * HOUR - (ride.problem!.panel!.phase === 'waiting' ? HOUR : 0));
      expect(panelOf(failed)).toEqual({ round: 0, phase: 'failed', phaseEndsAt: T0 + AT.last * HOUR, seats: [] });
      expect(errorOf(failed, noDraw, T0 + AT.draw * HOUR)).toBe('not_allowed_now');
      expect(must(failed, { type: 'concede', by: 'driver' }, T0 + AT.last * HOUR - 1).settlement).toMatchObject({ how: 'conceded', driverCents: 0 });
    }
    for (const ride of [rideIn('agreeing'), panelIn('voting')]) expect(errorOf(ride, noDraw, ride.problem!.reportedAt)).toBe('not_allowed_now');
  });
  it('seats only people who can be there', () => {
    const ride = panelIn('seating');
    const D = T0 + AT.draw * HOUR;
    const with_ = (...ids: string[]): RideEvent => ({ type: 'panel_seated', seats: ids.map((reviewerId) => ({ reviewerId, simulated: true })) });
    expect(errorOf(ride, with_('a', 'b', 'rose'), D)).toBe('wrong_person');
    expect(errorOf(ride, with_('a', 'b', 'sam'), D)).toBe('wrong_person');
    expect(errorOf(ride, with_('a', 'b', 'b'), D)).toBe('wrong_person');
    expect(errorOf(ride, seats(6), D)).toBe('not_allowed_now');
    expect(errorOf(rideIn('panel'), seats(5), T0)).toBe('not_allowed_now');
    expect(errorOf(panelIn('voting'), seats(5), V)).toBe('not_allowed_now');
  });
  it('takes one answer per reviewer', () => {
    const ride = must(panelIn('voting'), { type: 'vote', reviewerId: 'n0', choice: 2500, reason: ' Too short ' }, V);
    expect(panelOf(ride).seats[0]).toStrictEqual({ reviewerId: 'n0', simulated: true, acceptedAt: V - 1, vote: 2500, reason: 'Too short' });
    expect(errorOf(ride, votes(0, 0), V)).toBe('already_voted');
    expect(errorOf(ride, { type: 'recuse', reviewerId: 'n0' }, V)).toBe('already_voted');
    expect(errorOf(ride, votes(9, 0), V)).toBe('not_on_panel');
    expect(errorOf(ride, { type: 'recuse', reviewerId: 'n9' }, V)).toBe('not_on_panel');
    expect(errorOf(ride, { type: 'vote', reviewerId: 'n1', choice: 1234 as never, reason: null }, V)).toBe('invalid_amount');
    expect(errorOf(ride, votes(1, 0), V + 48 * HOUR)).toBe('not_allowed_now');
  });
  it('is not open for answers in any other state', () => {
    for (const state of STATES) {
      const ride = rideIn(state); // `panel` here is still waiting for the draw
      expect(errorOf(ride, votes(0, 0), T0)).toBe('not_allowed_now');
      expect(errorOf(ride, { type: 'recuse', reviewerId: 'n0' }, T0)).toBe('not_allowed_now');
      expect(errorOf(ride, seats(5), T0)).toBe('not_allowed_now');
    }
  });
  it('never decides at or after the end of the 7 days', () => {
    const ride = panelIn('voting');
    const late: Ride = cast({ ...ride, problem: { ...ride.problem!, deadlineAt: V + HOUR }, stateDeadlineAt: V + HOUR }, [10000, 10000, 10000]);
    expect(must(late, tick, V + HOUR).settlement).toMatchObject({ how: 'fallback', refundCents: 0, at: V + HOUR });
  });
  it('goes on with a panel saved when the waits were shorter', () => {
    const old = panelIn('seating');
    const at = T0 + 13 * HOUR;
    const saved: Ride = { ...old, problem: { ...old.problem!, panel: { ...panelOf(old), phaseEndsAt: at } }, stateDeadlineAt: at };
    expect(panelOf(must(saved, tick, at))).toMatchObject({ round: 1, phase: 'waiting', phaseEndsAt: T0 + AT.redraw * HOUR });
    expect(must(saved, tick, T0 + AT.last * HOUR).settlement!.how).toBe('fallback');
  });
});

describe('conceding', () => {
  const concede = (by: 'rider' | 'driver'): RideEvent => ({ type: 'concede', by });
  const all = { rider: { refundBps: 0, refundCents: 0, driverCents: 1421 }, driver: { refundBps: 10_000, refundCents: 1421, driverCents: 0 } };
  const agreeing = must(rideIn('agreeing', T0, 1421), { type: 'offer', by: 'driver', refundCents: 355 }, T0);
  const waiting = must(agreeing, { type: 'ask_panel', by: 'driver' }, T0);
  const seating = panelIn('seating', 0, waiting);
  const V = T0 + AT.votes * HOUR;
  const voting = must(panelIn('voting', 5, waiting), votes(0, 5000), V);
  const again = panelIn('voting', 5, must(seating, tick, V));

  it.each(['rider', 'driver'] as const)('by the %s gives the other one everything, at any point before the settlement', (by) => {
    for (const [ride, hours] of [[agreeing, 1], [waiting, 1], [seating, AT.draw], [voting, AT.votes], [again, AT.votesAgain]] as const) {
      const now = T0 + hours * HOUR;
      expect(availableActions(ride, by, now)).toContain('concede');
      const over = must(ride, concede(by), now);
      expect(over.settlement).toStrictEqual({ how: 'conceded', ...all[by], at: now, concededBy: by });
      expect(over).toMatchObject({ state: 'settled', stateDeadlineAt: null });
      expect(over.problem!.panel?.phase ?? 'closed').toBe('closed');
    }
  });
  it('stops the panel', () => {
    const over = must(voting, concede('rider'), V);
    expect(errorOf(over, votes(1, 10_000), V)).toBe('not_allowed_now');
    expect(errorOf(must(seating, concede('rider'), V - 1), seats(5), V - 1)).toBe('not_allowed_now');
    expect(errorOf(over, concede('driver'), V)).toBe('not_allowed_now');
  });
  it('is too late from the deadline on, when the neighbors have decided', () => {
    const decided = [1, 2].reduce((ride, i) => must(ride, votes(i, 5000), V), voting);
    const due = nextDeadline(decided)!;
    expect(must(decided, concede('driver'), due - 1).settlement!.how).toBe('conceded');
    expect(errorOf(decided, concede('driver'), due)).toBe('not_allowed_now');
  });
  it('is not possible without an open money question, or once safety is involved', () => {
    const note = must(rideIn('ended'), reports('rider', { askedCents: null }), T0);
    for (const ride of [note, rideIn('ended'), must(voting, { type: 'safety_report', by: 'rider' }, V)]) {
      for (const by of ['rider', 'driver'] as const) expect(errorOf(ride, concede(by), T0)).toBe('not_allowed_now');
    }
  });
});

describe('safety', () => {
  const report: RideEvent = { type: 'safety_report', by: 'driver' };
  it('puts the fare on hold with no clock and no payment', () => {
    const ride = must(rideIn('on_the_way'), report, T0 + 1);
    expect(ride).toMatchObject({ state: 'safety_hold', settlement: null, stateDeadlineAt: null, problem: { kind: 'unsafe', reportedBy: 'driver', reportedAt: T0 + 1 } });
    expect(must(ride, tick, T0 + 100_000 * HOUR)).toBe(ride);
  });
  it('keeps what was said and takes the case away from the neighbors', () => {
    const V = T0 + AT.votes * HOUR;
    const before = must(panelIn('voting'), votes(0, 0), V);
    const ride = must(before, report, V);
    expect(ride.problem).toMatchObject({ kind: 'unsafe', panel: null, statement: before.problem!.statement, askedCents: before.problem!.askedCents });
    expect(errorOf(ride, votes(1, 0), V)).toBe('not_allowed_now');
  });
  it('remembers where the ride was, and keeps the trip and its clock going', () => {
    const trip = rideIn('in_trip');
    const held = must(trip, report, T0 + 1);
    expect(held.held).toStrictEqual({ from: 'in_trip', at: T0 + 1, by: 'driver' });
    expect(nextDeadline(held)).toBe(nextDeadline(trip));
    const over = must(held, { type: 'end', by: 'rider', metersFromDropoff: 40 }, T0 + HOUR);
    expect(over).toMatchObject({ state: 'safety_hold', endedAt: T0 + HOUR, endedBy: 'person', endedMetersFromDropoff: 40, stateDeadlineAt: null, settlement: null });
    expect(errorOf(over, { type: 'end', by: 'rider', metersFromDropoff: 1 }, T0 + HOUR)).toBe('not_allowed_now');
  });
  it('takes a second report without an error and keeps the first of each side', () => {
    const first = must(rideIn('in_trip'), report, T0 + 1);
    expect(must(first, report, T0 + 2)).toBe(first);
    const both = must(first, { type: 'safety_report', by: 'rider' }, T0 + 3);
    expect(both).toStrictEqual({ ...first, held: { from: 'in_trip', at: T0 + 1, by: 'driver', alsoAt: T0 + 3 } });
    for (const by of ['rider', 'driver'] as const) expect(must(both, { type: 'safety_report', by }, T0 + 4)).toBe(both);
  });
  it('is the only way to report danger', () => {
    expect(errorOf(rideIn('ended'), reports('rider', { kind: 'unsafe', askedCents: null }), T0)).toBe('not_allowed_now');
  });
});

describe('viewFor', () => {
  const SIDES = [['rider', 'driver'], ['driver', 'rider']] as const;

  it('shows any other ride as it is', () => {
    for (const state of STATES.filter((s) => s !== 'safety_hold')) for (const role of ['rider', 'driver'] as const) {
      const ride = rideIn(state);
      expect(viewFor(ride, role)).toBe(ride);
    }
  });
  it.each(SIDES)('during the trip, a report by the %s leaves no trace for the %s', (by, other) => {
    const trip = rideIn('in_trip');
    const held = must(trip, { type: 'safety_report', by }, T0 + 60 * SECOND);
    for (const now of [T0 + 60 * SECOND, T0 + 11 * HOUR]) {
      expect(viewFor(must(held, tick, now), other)).toStrictEqual(must(trip, tick, now));
      expect(availableActions(held, other, now)).toEqual(availableActions(trip, other, now));
    }
    // Whatever the other side tries, the answer is the one an ordinary trip gives.
    const tries: RideEvent[] = [{ type: 'cancel', by: other }, { type: 'all_good', by: 'rider' }, reports(other), { type: 'concede', by: other }, { type: 'statement', by: other, text: 'x' }];
    for (const event of tries) expect(errorOf(held, event, T0 + HOUR)).toBe(errorOf(trip, event, T0 + HOUR));
  });
  it.each(SIDES)('after the trip, a report by the %s is a hold for the %s, without who or when', (by, other) => {
    const held = must(must(rideIn('in_trip'), { type: 'safety_report', by }, T0 + 1), { type: 'end', by: other, metersFromDropoff: 5 }, T0 + HOUR);
    const view = viewFor(held, other);
    expect(view).toStrictEqual({ ...held, held: { from: 'in_trip', at: T0 + HOUR }, problem: null });
    expect(JSON.stringify(view)).not.toMatch(/"(by|reportedBy|alsoAt)"/);
  });
  it.each(SIDES)('before a trip, the hold by the %s is there for the %s at once', (by, other) => {
    for (const state of ['on_the_way', 'arrived'] as const) {
      const held = must(rideIn(state), { type: 'safety_report', by }, T0 + 1);
      expect(viewFor(held, other)).toMatchObject({ state: 'safety_hold', held: { from: state, at: T0 + 1 }, problem: null });
      expect(viewFor(held, other).held).not.toHaveProperty('by');
    }
  });
  it.each(SIDES)('always shows the %s their own report, also when the %s reported too', (by, other) => {
    const first = must(rideIn('in_trip'), { type: 'safety_report', by }, T0 + 1);
    const both = must(first, { type: 'safety_report', by: other }, T0 + 2);
    const mine = { state: 'safety_hold', held: { from: 'in_trip', at: T0 + 1, by }, problem: { kind: 'unsafe', reportedBy: by, reportedAt: T0 + 1 } };
    expect(viewFor(first, by)).toMatchObject(mine);
    expect(viewFor(both, by)).toStrictEqual(viewFor(first, by));
    expect(viewFor(both, other)).toMatchObject({ state: 'safety_hold', held: { from: 'in_trip', at: T0 + 2, by: other }, problem: { reportedBy: other, reportedAt: T0 + 2 } });
    expect(viewFor(both, other).held).not.toHaveProperty('alsoAt');
  });
});

it('never changes the ride it was given', () => {
  const freeze = <T>(value: T): T => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  for (const state of STATES) {
    const ride = freeze(rideIn(state));
    for (const event of [tick, accepts(T0), reports(), seats(5), { type: 'offer', by: 'driver', refundCents: 5 }, { type: 'statement', by: 'rider', text: 'x' }] as RideEvent[]) {
      expect(() => step(ride, event, T0 + 30 * HOUR)).not.toThrow();
      expect(() => step(ride, event, T0)).not.toThrow();
    }
  }
  const [seating, voting] = [freeze(panelIn('seating')), freeze(panelIn('voting'))];
  expect(step(seating, seats(5), T0 + AT.draw * HOUR).ok).toBe(true);
  expect(step(voting, votes(0, 0), T0 + AT.votes * HOUR).ok).toBe(true);
});
