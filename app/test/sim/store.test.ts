import { describe, expect, it, vi } from 'vitest';
import { createReader, createTicker, same } from '../../src/state/store';
import { MINUTE, SECOND, onboarded, pass, rideTo, useFakeTime } from './helpers';

useFakeTime();

describe('what screens read', () => {
  it('compares by content', () => {
    expect(same({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    for (const [a, b] of [[{ a: 1 }, { a: 2 }], [{ a: 1 }, { b: 1 }], [{ a: undefined }, {}], [[1], [1, 2]], [[], {}], [null, {}], [0, '0']]) expect(same(a, b)).toBe(false);
  });

  it('stays the same object until something changed, so nothing is drawn twice', async () => {
    const s = await onboarded();
    await pass(SECOND);
    const reads = {
      me: createReader(s.account.subscribe, () => s.account.me()),
      rides: createReader(s.network.subscribe, () => s.network.myRides('rider')),
      cases: createReader(s.network.subscribe, () => s.review.cases()),
      earnings: createReader(s.network.subscribe, () => s.driver.earnings()),
      community: createReader(s.network.subscribe, () => s.review.community()),
    };
    Object.values(reads).forEach((r) => r.subscribe(() => {}));
    const first = Object.values(reads).map((r) => r.getSnapshot());
    await pass(10 * SECOND);
    s.practice!.setNextTrip('late'); // a change none of these are about
    expect(Object.values(reads).every((r, i) => r.getSnapshot() === first[i])).toBe(true);
    await s.account.update({ firstName: 'Bea' });
    expect(reads.me.getSnapshot()).not.toBe(first[0]);
    expect(reads.cases.getSnapshot()).toBe(first[2]);
  });

  it('announces a whole ride with few calls, not one per second', async () => {
    const s = await onboarded();
    const heard = vi.fn();
    s.network.subscribe(heard);
    await rideTo(s, 'ended'); // about a minute and a half
    expect(heard.mock.calls.length).toBeLessThan(15);
  });

  it('tells the new time together with what happened, also right after the last tick', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'ended');
    const ticker = createTicker(s);
    const off = ticker.subscribe(() => {});
    await pass(1500);
    const seen: number[] = [];
    s.network.subscribe(() => seen.push(ticker.getSnapshot() - s.practice!.now()));
    s.practice!.skipToNextDeadline(id); // a whole day
    expect(s.network.ride(id)!.state).toBe('settled');
    expect(seen).toEqual([0]);
    off();
  });

  it('ticks once a second at any speed, and not at all when nobody looks', async () => {
    const s = await onboarded();
    s.practice!.setSpeed(60);
    const ticker = createTicker(s);
    const heard = vi.fn();
    const other = vi.fn();
    const off = ticker.subscribe(heard);
    const offOther = ticker.subscribe(other);
    await pass(10 * SECOND);
    expect(heard.mock.calls.length).toBeGreaterThanOrEqual(5);
    expect(heard.mock.calls.length).toBeLessThanOrEqual(10);
    expect(other.mock.calls.length).toBe(heard.mock.calls.length);
    expect(s.practice!.now() - ticker.getSnapshot()).toBeLessThanOrEqual(2 * MINUTE);
    off();
    offOther();
    heard.mockClear();
    const still = ticker.getSnapshot();
    await pass(10 * SECOND);
    expect(heard).not.toHaveBeenCalled();
    expect(ticker.getSnapshot()).toBe(still);
  });
});
