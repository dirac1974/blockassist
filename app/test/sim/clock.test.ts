import { describe, expect, it, vi } from 'vitest';
import { HOUR, MINUTE, SECOND, START, book, memoryStorage, onboarded, pass, reach, reload, rideTo, stateOf, useFakeTime } from './helpers';

useFakeTime();

describe('practice time', () => {
  it('runs with the wall clock at speed 1, and 10 or 60 times faster', async () => {
    const s = await onboarded();
    for (const speed of [1, 10, 60] as const) {
      s.practice!.setSpeed(speed);
      const before = s.practice!.now();
      await pass(20 * SECOND);
      expect(s.practice!.now() - before).toBe(20 * SECOND * speed);
    }
  });

  it('never goes back: not after a new speed, a skip, a reload or a phone clock that was changed', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage });
    let last = 0;
    const check = () => { const now = s.practice!.now(); expect(now).toBeGreaterThanOrEqual(last); last = now; };
    const { id } = await book(s);
    for (const speed of [60, 1, 10, 1] as const) {
      s.practice!.setSpeed(speed);
      for (let i = 0; i < 20; i++) { await pass(170); check(); }
    }
    s.practice!.skipToNextDeadline(id);
    check();
    vi.setSystemTime(START - 5 * HOUR);
    check();
    await pass(10 * SECOND);
    check();
    const before = s.practice!.now();
    await pass(10 * SECOND);
    expect(s.practice!.now()).toBeGreaterThan(before); // and it keeps running
    s.practice!.setSpeed(60);
    await pass(3 * SECOND);
    check();
    s = await reload(s, { storage });
    check();
  });

  it('keeps speed and time across a reload', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    s.practice!.setSpeed(10);
    s.practice!.setNextTrip('late');
    await pass(MINUTE);
    const before = s.practice!.now();
    const again = await reload(s, { storage });
    expect(again.practice!.now()).toBe(before);
    expect(again.practice!.speed()).toBe(10);
    expect(again.practice!.nextTrip()).toBe('late');
  });

  it('shows no time that contradicts the ride, even when timers come late', async () => {
    const s = await onboarded();
    const ride = await rideTo(s, 'ended');
    vi.setSystemTime(Date.now() + 40 * HOUR); // the phone slept: no timer has run yet
    expect(s.practice!.now()).toBeLessThanOrEqual(ride.stateDeadlineAt!);
    expect(stateOf(s, ride.id)).toBe('ended');
    await pass(MINUTE);
    expect(s.network.ride(ride.id)!.settlement).toMatchObject({ how: 'auto', at: ride.stateDeadlineAt });
    expect(s.practice!.now()).toBeGreaterThan(ride.stateDeadlineAt!);
  });

  it('takes a skip to exactly one next thing', async () => {
    const s = await onboarded();
    const { id } = await book(s);
    const seen = [stateOf(s, id)];
    for (let i = 0; i < 12 && stateOf(s, id) !== 'settled'; i++) {
      s.practice!.skipToNextDeadline(id);
      seen.push(stateOf(s, id));
    }
    expect(seen.filter((x, i) => x !== seen[i - 1])).toEqual(['searching', 'on_the_way', 'arrived', 'in_trip', 'ended', 'settled']);
    const now = s.practice!.now();
    s.practice!.skipToNextDeadline(id); // over: nothing to skip to
    s.practice!.skipToNextDeadline('ride-none');
    expect(s.practice!.now()).toBe(now);
  });

  it('works at the highest speed without losing the search to the clock', async () => {
    const s = await onboarded();
    s.practice!.setSpeed(60);
    const { id } = await book(s);
    await reach(s, id, 'ended', MINUTE);
  });
});
