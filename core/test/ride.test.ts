import { describe, expect, it } from 'vitest';
import { availableActions, clockMs, newRide, nextDeadline, step } from '../src';
import type { Ride, RideEvent } from '../src';
import { DRIVER, HOUR, SECOND, STATES, T0, accepts, booked, errorOf, must, reports, rideIn, seats, votes } from './helpers';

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
    expect(ride.settlement).toMatchObject({ how: 'fallback', refundCents: 0, at: T0 + (24 + 12 + 12) * HOUR });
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
      statement: { rider: null, driver: 'Wet seat' }, suggestion: null, offers: [], panel: null, deadlineAt: T0 + 169 * HOUR,
    });
  });
  it('refuses an impossible amount', () => {
    for (const askedCents of [-1, 1421, 0.5]) expect(errorOf(rideIn('ended'), reports('rider', { askedCents }), T0)).toBe('invalid_amount');
  });
  it('does not treat what someone asked for as a signed offer', () => {
    const ride = must(rideIn('ended'), reports('driver', { askedCents: 700 }), T0);
    expect(errorOf(ride, { type: 'accept_offer', by: 'rider', refundCents: 700 }, T0)).toBe('not_allowed_now');
    expect(must(must(ride, { type: 'ask_panel', by: 'rider' }, T0), seats(0), T0).settlement!.refundCents).toBe(0);
  });
  it('accepts the latest offer of the other side', () => {
    let ride = rideIn('agreeing');
    for (const [by, refundCents] of [['driver', 300], ['driver', 200], ['rider', 900]] as const) ride = must(ride, { type: 'offer', by, refundCents }, T0);
    expect(must(ride, { type: 'accept_offer', by: 'rider', refundCents: 200 }, T0 + 5).settlement).toStrictEqual({ how: 'agreed', refundBps: null, refundCents: 200, driverCents: 1220, at: T0 + 5 });
    expect(must(ride, { type: 'accept_offer', by: 'driver', refundCents: 900 }, T0).settlement).toMatchObject({ refundCents: 900, driverCents: 520 });
  });
  it('lets both sides use their own words until voting starts', () => {
    let ride = must(rideIn('agreeing'), { type: 'statement', by: 'driver', text: 'The road was closed' }, T0);
    ride = must(ride, { type: 'ask_panel', by: 'driver' }, T0);
    ride = must(ride, { type: 'statement', by: 'rider', text: ' ' }, T0);
    expect(ride.problem!.statement).toEqual({ rider: null, driver: 'The road was closed' });
    ride = must(ride, seats(5), T0);
    expect(errorOf(ride, { type: 'statement', by: 'rider', text: 'Wait' }, T0)).toBe('not_allowed_now');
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
  const voting = (n = 5, now = T0): Ride => must(rideIn('panel'), seats(n), now);
  const cast = (ride: Ride, list: Parameters<typeof votes>[1][], now = T0): Ride => list.reduce((r, choice, i) => must(r, votes(i, choice), now), ride);

  it('decides once everyone has answered', () => {
    const ride = cast(voting(), [10000, 2500, 'cannot_tell', 2500, 5000], T0 + HOUR);
    expect(ride.settlement).toStrictEqual({
      how: 'panel', refundBps: 3750, refundCents: 533, driverCents: 887, at: T0 + HOUR, votes: [2500, 2500, 5000, 10000, 'cannot_tell'],
    });
    expect(ride.problem!.panel).toMatchObject({ phase: 'closed', phaseEndsAt: T0 + HOUR });
  });
  it('decides at the deadline with whoever answered', () => {
    const ride = cast(voting(), [0, 5000, 10000]);
    expect(ride.state).toBe('panel');
    expect(must(ride, tick, T0 + 48 * HOUR).settlement).toMatchObject({ how: 'panel', refundBps: 5000, at: T0 + 48 * HOUR });
  });
  it('stops waiting when a decision has become impossible', () => {
    const ride = cast(voting(), ['cannot_tell', 'cannot_tell', 'cannot_tell'], T0 + HOUR);
    expect(ride.problem!.panel).toEqual({ round: 1, phase: 'seating', phaseEndsAt: T0 + 13 * HOUR, seats: [] });
  });
  it('gives up after one redraw and pays what the driver had offered', () => {
    let ride = must(must(rideIn('agreeing'), { type: 'offer', by: 'driver', refundCents: 355 }, T0), { type: 'ask_panel', by: 'rider' }, T0);
    ride = must(must(ride, seats(5), T0), tick, T0 + 48 * HOUR);
    expect(ride.problem!.panel!.round).toBe(1);
    ride = must(must(ride, seats(4, 5), T0 + 49 * HOUR), tick, T0 + 97 * HOUR);
    expect(ride.settlement).toStrictEqual({ how: 'fallback', refundBps: null, refundCents: 355, driverCents: 1065, at: T0 + 97 * HOUR });
  });
  it('goes on without someone who steps aside, while enough are left', () => {
    let ride = must(voting(4), { type: 'recuse', reviewerId: 'n0' }, T0);
    expect(ride.problem!.panel!.seats.map((s) => s.reviewerId)).toEqual(['n1', 'n2', 'n3']);
    expect(errorOf(ride, votes(0, 0), T0)).toBe('not_on_panel');
    ride = must(ride, { type: 'recuse', reviewerId: 'n1' }, T0);
    expect(ride.problem!.panel).toMatchObject({ round: 1, phase: 'seating' });
  });
  it('too few seats: a redraw, then the fallback; an empty pool ends it at once', () => {
    const second = must(rideIn('panel'), seats(2), T0 + HOUR);
    expect(second.problem!.panel).toMatchObject({ round: 1, phaseEndsAt: T0 + 13 * HOUR });
    expect(must(second, seats(2), T0 + 2 * HOUR).settlement!.how).toBe('fallback');
    expect(must(rideIn('panel'), seats(0), T0 + HOUR).settlement).toMatchObject({ how: 'fallback', at: T0 + HOUR });
  });
  it('seats only people who can be there', () => {
    const ride = rideIn('panel');
    const with_ = (...ids: string[]): RideEvent => ({ type: 'panel_seated', seats: ids.map((reviewerId) => ({ reviewerId, simulated: true })) });
    expect(errorOf(ride, with_('a', 'b', 'rose'), T0)).toBe('wrong_person');
    expect(errorOf(ride, with_('a', 'b', 'sam'), T0)).toBe('wrong_person');
    expect(errorOf(ride, with_('a', 'b', 'b'), T0)).toBe('wrong_person');
    expect(errorOf(ride, seats(6), T0)).toBe('not_allowed_now');
    expect(errorOf(voting(), seats(5), T0)).toBe('not_allowed_now');
  });
  it('takes one answer per reviewer', () => {
    const ride = must(voting(), { type: 'vote', reviewerId: 'n0', choice: 2500, reason: ' Too short ' }, T0);
    expect(ride.problem!.panel!.seats[0]).toStrictEqual({ reviewerId: 'n0', simulated: true, acceptedAt: T0, vote: 2500, reason: 'Too short' });
    expect(errorOf(ride, votes(0, 0), T0)).toBe('already_voted');
    expect(errorOf(ride, { type: 'recuse', reviewerId: 'n0' }, T0)).toBe('already_voted');
    expect(errorOf(ride, votes(9, 0), T0)).toBe('not_on_panel');
    expect(errorOf(ride, { type: 'recuse', reviewerId: 'n9' }, T0)).toBe('not_on_panel');
    expect(errorOf(ride, { type: 'vote', reviewerId: 'n1', choice: 1234 as never, reason: null }, T0)).toBe('invalid_amount');
    expect(errorOf(ride, votes(1, 0), T0 + 48 * HOUR)).toBe('not_allowed_now');
  });
  it('is not open for answers in any other state', () => {
    for (const state of STATES) {
      const ride = rideIn(state); // `panel` here is still finding reviewers
      expect(errorOf(ride, votes(0, 0), T0)).toBe('not_allowed_now');
      expect(errorOf(ride, { type: 'recuse', reviewerId: 'n0' }, T0)).toBe('not_allowed_now');
      if (state !== 'panel') expect(errorOf(ride, seats(5), T0)).toBe('not_allowed_now');
    }
  });
  it('never runs past the dispute deadline', () => {
    const ride = rideIn('panel');
    const late: Ride = { ...ride, problem: { ...ride.problem!, deadlineAt: T0 + 13 * HOUR } };
    const secondTry = must(late, tick, T0 + 12 * HOUR);
    expect(nextDeadline(secondTry)).toBe(T0 + 13 * HOUR);
    expect(must(secondTry, tick, T0 + 13 * HOUR).settlement!.how).toBe('fallback');
    const firstVote = must(late, seats(5), T0 + HOUR);
    expect(must(firstVote, tick, T0 + 13 * HOUR).settlement).toMatchObject({ how: 'fallback', at: T0 + 13 * HOUR });
  });
});

describe('conceding', () => {
  const concede = (by: 'rider' | 'driver'): RideEvent => ({ type: 'concede', by });
  const all = { rider: { refundBps: 0, refundCents: 0, driverCents: 1421 }, driver: { refundBps: 10_000, refundCents: 1421, driverCents: 0 } };
  const agreeing = must(rideIn('agreeing', T0, 1421), { type: 'offer', by: 'driver', refundCents: 355 }, T0);
  const seating = must(agreeing, { type: 'ask_panel', by: 'driver' }, T0);
  const voting = must(must(seating, seats(5), T0), votes(0, 5000), T0);
  const again = must(must(seating, seats(2), T0), seats(5), T0);

  it.each(['rider', 'driver'] as const)('by the %s gives the other one everything, at any point before the settlement', (by) => {
    for (const ride of [agreeing, seating, voting, again]) {
      expect(availableActions(ride, by, T0 + HOUR)).toContain('concede');
      const over = must(ride, concede(by), T0 + HOUR);
      expect(over.settlement).toStrictEqual({ how: 'conceded', ...all[by], at: T0 + HOUR, concededBy: by });
      expect(over).toMatchObject({ state: 'settled', stateDeadlineAt: null });
      expect(over.problem!.panel?.phase ?? 'closed').toBe('closed');
    }
  });
  it('stops the panel', () => {
    const over = must(voting, concede('rider'), T0);
    expect(errorOf(over, votes(1, 10_000), T0)).toBe('not_allowed_now');
    expect(errorOf(must(seating, concede('rider'), T0), seats(5), T0)).toBe('not_allowed_now');
    expect(errorOf(over, concede('driver'), T0)).toBe('not_allowed_now');
  });
  it('is too late from the deadline on, when the neighbors have decided', () => {
    const decided = [1, 2].reduce((ride, i) => must(ride, votes(i, 5000), T0), voting);
    const due = nextDeadline(decided)!;
    expect(must(decided, concede('driver'), due - 1).settlement!.how).toBe('conceded');
    expect(errorOf(decided, concede('driver'), due)).toBe('not_allowed_now');
  });
  it('is not possible without an open money question, or once safety is involved', () => {
    const note = must(rideIn('ended'), reports('rider', { askedCents: null }), T0);
    for (const ride of [note, rideIn('ended'), must(voting, { type: 'safety_report', by: 'rider' }, T0)]) {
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
    const before = must(must(rideIn('panel'), seats(5), T0), votes(0, 0), T0);
    const ride = must(before, report, T0);
    expect(ride.problem).toMatchObject({ kind: 'unsafe', panel: null, statement: before.problem!.statement, askedCents: before.problem!.askedCents });
    expect(errorOf(ride, votes(1, 0), T0)).toBe('not_allowed_now');
  });
  it('is the only way to report danger', () => {
    expect(errorOf(rideIn('ended'), reports('rider', { kind: 'unsafe', askedCents: null }), T0)).toBe('not_allowed_now');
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
  const voting = freeze(must(rideIn('panel'), seats(5), T0));
  expect(() => step(voting, votes(0, 0), T0)).not.toThrow();
});
