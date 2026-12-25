import { readFileSync } from 'node:fs';
import type { Ride } from '@blockassist/core';
import { describe, expect, it } from 'vitest';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { linesFor } from '../../src/adapters/sim/ledger';
import { readWorld } from '../../src/adapters/sim/readWorld';
import type { World } from '../../src/adapters/sim/world';
import type { SimServices } from '../../src/adapters/sim';
import { ANA, BEA, HOUR, book, driveTo, memoryStorage, onboarded, open, pass, reach, reload, rideTo, savedWorld, signIn, skipToPanel, stateOf, until, useFakeTime } from './helpers';

useFakeTime();

const START = 100_00;
const kinds = (s: SimServices, id: string) => s.money.lines().filter((l) => l.rideId === id).reverse().map((l) => [l.kind, l.cents]);

/** The ways a ride can end for a rider, and how much of the fare comes back. */
const endings: Record<string, (s: SimServices) => Promise<Ride>> = {
  all_good: async (s) => s.network.act((await rideTo(s, 'ended')).id, { type: 'all_good', by: 'rider' }),
  auto: async (s) => { const { id } = await rideTo(s, 'ended'); await reach(s, id, 'settled', 30 * HOUR); return s.network.ride(id)!; },
  agreed: async (s) => {
    const { id } = await asked(s);
    await until(() => s.network.ride(id)!.problem!.offers.length > 0 || stateOf(s, id) === 'settled', HOUR);
    if (stateOf(s, id) !== 'settled') await s.network.act(id, { type: 'accept_offer', by: 'rider', refundCents: s.network.ride(id)!.problem!.offers.at(-1)!.refundCents });
    return s.network.ride(id)!;
  },
  conceded: async (s) => s.network.concede((await asked(s)).id),
  panel: async (s) => {
    const { id } = await asked(s);
    await s.network.act(id, { type: 'ask_panel', by: 'rider' });
    skipToPanel(s, id, 'voting');
    for (let i = 0; i < 9 && stateOf(s, id) !== 'settled'; i++) s.practice!.skipToNextDeadline(id);
    return s.network.ride(id)!;
  },
  cancelled: async (s) => s.network.act((await rideTo(s, 'on_the_way')).id, { type: 'cancel', by: 'rider' }),
  'nobody came': async (s) => {
    s.practice!.setNextTrip('no_driver');
    const { id } = await book(s);
    await reach(s, id, 'cancelled');
    return s.network.ride(id)!;
  },
};
const asked = async (s: SimServices) => s.network.act((await rideTo(s, 'ended')).id, { type: 'report', by: 'rider', kind: 'wrong_route', askedCents: 400, statement: 'x' });

describe('money', () => {
  it('starts with one hundred dollars, as one line', async () => {
    const s = await onboarded();
    expect(s.money.lines()).toEqual([{ id: 'money-1', at: expect.any(Number), kind: 'added', cents: START, rideId: null }]);
    expect([s.money.free(), s.money.held()]).toEqual([START, 0]);
  });

  for (const [how, go] of Object.entries(endings)) {
    it(`is held for a ride and goes where it is due: ${how}`, async () => {
      const s = await onboarded({ script: { answers: how === 'agreed' ? 'agree' : 'silent', neighborVotes: () => 5000 } });
      const ride = await go(s);
      const fare = ride.quote.totalCents;
      const { refundCents, driverCents } = ride.settlement!;
      expect(ride.settlement!.how).toBe(how === 'nobody came' ? 'cancelled' : how);
      if (how === 'panel') expect(Math.min(refundCents, driverCents)).toBeGreaterThan(0);
      expect(kinds(s, ride.id)).toEqual([['held', fare], ...(refundCents ? [['returned', refundCents]] : []), ...(driverCents ? [['fare_paid', driverCents]] : [])]);
      expect([s.money.free(), s.money.held()]).toEqual([START - driverCents, 0]);
      expect(s.money.lines()[0]!.at).toBe(ride.settlement!.at);
    });
  }

  it('is split by the fixed rule if no neighbors can decide', async () => {
    const s = await onboarded({ script: { answers: 'silent', neighborVotes: () => null } });
    const { id } = await asked(s);
    for (let i = 0; i < 30 && stateOf(s, id) !== 'settled'; i++) s.practice!.skipToNextDeadline(id);
    const { settlement } = s.network.ride(id)!;
    expect(settlement!.how).toBe('fallback');
    expect([s.money.free(), s.money.held()]).toEqual([START - settlement!.driverCents, 0]);
  });

  it('stays held on a safety hold', async () => {
    const s = await onboarded();
    const { id, quote } = await rideTo(s, 'on_the_way');
    await s.network.act(id, { type: 'safety_report', by: 'rider' });
    await pass(30 * 24 * HOUR);
    expect(kinds(s, id)).toEqual([['held', quote.totalCents]]);
    expect([s.money.free(), s.money.held()]).toEqual([START - quote.totalCents, quote.totalCents]);
  });

  it('comes in for a drive when the fare is settled, together with the earnings', async () => {
    const s = await onboarded({ script: { riderAfterwards: 'silent' } }, 'driver');
    const { id, quote } = await driveTo(s, 'ended');
    expect([s.money.free(), s.driver.earnings().yoursNowCents]).toEqual([START, 0]);
    s.money.subscribe(() => expect(s.money.free() - START).toBe(s.driver.earnings().yoursNowCents));
    await s.driver.setOnline(false);
    await reach(s, id, 'settled', 30 * HOUR);
    expect(kinds(s, id)).toEqual([['fare_earned', quote.totalCents]]);
    expect([s.money.free(), s.money.held()]).toEqual([START + quote.totalCents, 0]);
  });

  it('must be enough for the fare, to the cent, and can be added', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage });
    const { id, quote } = await book(s);
    await s.network.act(id, { type: 'cancel', by: 'rider' });
    const leave = async (cents: number) => {
      await s.saved();
      s.stop();
      const world = savedWorld(storage);
      world.money = [{ id: 'money-1', at: 1, kind: 'added', cents, rideId: null }];
      storage.data.set(STORAGE_KEY, JSON.stringify(world));
      s = await open({ storage, seed: cents });
    };
    await leave(quote.totalCents - 1);
    await expect(book(s)).rejects.toMatchObject({ code: 'not_enough_money' });
    expect([s.network.activeRide('rider'), s.money.held()]).toEqual([null, 0]);
    await s.money.add(1);
    await book(s);
    expect([s.money.free(), s.money.held()]).toEqual([0, quote.totalCents]);
    for (const cents of [0, -5, 1.5, NaN, 1000_01]) await expect(s.money.add(cents)).rejects.toMatchObject({ code: 'invalid_amount' });
    await s.money.add(1000_00);
    expect(s.money.free()).toBe(1000_00);
  });

  it('is the same after closing the app', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    await rideTo(s, 'on_the_way');
    const before = s.money.lines();
    expect((await reload(s, { storage, seed: 2 })).money.lines()).toEqual(before);
  });

  it('is put aside with the rest if it cannot be right', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    await rideTo(s, 'on_the_way');
    await s.saved();
    const broken: ((w: World) => void)[] = [
      (w) => { w.money.shift(); }, // more held than there ever was
      (w) => { w.money[0]!.cents = 10.5; },
      (w) => { w.money[0]!.kind = 'gift' as never; },
      (w) => { w.signedIn = 'somebody'; },
      (w) => { w.signedIn = null; }, // whose rides are these?
      (w) => { w.accounts = []; },
    ];
    expect(readWorld(JSON.stringify(savedWorld(storage)), Date.now())!.damaged).toEqual([]);
    for (const [i, break_] of broken.entries()) {
      const world = savedWorld(storage);
      break_(world);
      const read = readWorld(JSON.stringify(world), Date.now())!;
      expect(read.damaged, `${i}`).toHaveLength(1);
      expect(read.damaged[0], `${i}`).toContain('"firstName":"Ana"');
      expect([read.world.signedIn, read.world.me, read.world.money], `${i}`).toEqual([null, null, []]);
    }
  });
});

describe('a practice world from before accounts', () => {
  // Saved by the app as it was at commit 6c573cc: rides settled, agreed, cancelled, on hold and under way, and one drive.
  const saved = readFileSync(new URL('./fixtures/before-accounts.json', import.meta.url), 'utf8');
  const old = JSON.parse(saved) as World;
  const opened = async () => {
    const storage = memoryStorage();
    storage.data.set(STORAGE_KEY, saved);
    return { storage, s: await open({ storage }) };
  };

  it('shows nothing until somebody signs in, and then all of it', async () => {
    const { s } = await opened();
    expect([s.signIn.session(), s.account.me(), s.network.myRides('rider'), s.signIn.returning()]).toEqual([null, null, [], true]);
    expect(await signIn(s)).toEqual({ isNew: false });
    expect(s.account.me()).toMatchObject({ id: old.me!.id, firstName: 'Ana', onboarded: true, needs: { walker: true }, people: [{ name: 'Sam' }] });
    const ids = (side: string) => old.entries.filter((e) => e.side === side).map((e) => e.ride.id).reverse();
    expect(s.network.myRides('rider').map((r) => r.id)).toEqual(ids('rider'));
    expect(s.network.myRides('driver').map((r) => r.id)).toEqual(ids('driver'));
  });

  it('books its rides into the lines, and the ride under way ends like any other', async () => {
    const { s } = await opened();
    await signIn(s);
    const rides = s.network.myRides('rider');
    const active = s.network.activeRide('rider')!;
    const paid = rides.reduce((n, r) => n + (r.settlement?.driverCents ?? 0), 0);
    const earned = s.driver.earnings().yoursNowCents;
    expect([paid > 0, earned > 0]).toEqual([true, true]);
    expect(s.money.held()).toBe(rides.filter((r) => !r.settlement).reduce((n, r) => n + r.quote.totalCents, 0));
    expect(s.money.free() + s.money.held()).toBe(START + earned - paid);
    expect(s.money.lines().filter((l) => l.kind === 'added')).toHaveLength(1);
    const at = s.money.lines().map((l) => l.at);
    expect([...at].sort((a, b) => b - a)).toEqual(at);
    await reach(s, active.id, 'ended');
    await s.network.act(active.id, { type: 'all_good', by: 'rider' });
    expect(kinds(s, active.id)).toEqual([['held', active.quote.totalCents], ['fare_paid', active.quote.totalCents]]);
  });

  it('is taken over once, by the first account', async () => {
    const { s, storage } = await opened();
    await signIn(s, BEA);
    expect(s.account.me()!.firstName).toBe('Ana');
    expect(await signIn(s, ANA)).toEqual({ isNew: true });
    expect([s.account.me(), s.network.myRides('rider')]).toEqual([null, []]);
    expect(savedWorld(storage).unclaimed).toBeNull();
  });

  it('waits through closing the app, and is gone after starting over', async () => {
    const { s, storage } = await opened();
    const again = await reload(s, { storage, seed: 2 });
    expect(again.signIn.returning()).toBe(true);
    await again.account.reset();
    expect(again.signIn.returning()).toBe(false);
    expect(await signIn(again)).toEqual({ isNew: true });
    expect(again.account.me()).toBeNull();
  });

  it('starts with enough if its rides cost more, still as one line', () => {
    const ride = (n: number, driverCents: number, settled = true) => ({
      side: 'rider', ride: { id: `r${n}`, bookedAt: n * 10, quote: { totalCents: 45_00 }, settlement: settled ? { at: n * 10 + 5, refundCents: 45_00 - driverCents, driverCents } : null } as Ride,
    });
    const lines = linesFor([ride(1, 45_00), ride(2, 45_00), ride(3, 45_00), ride(4, 0), ride(5, 0, false)], 999);
    expect(lines[0]).toMatchObject({ kind: 'added', cents: 200_00, at: 10 }); // 3 paid and 1 held: $180
    expect(lines.filter((l) => l.kind === 'added')).toHaveLength(1);
    expect(linesFor([ride(1, 45_00), ride(2, 45_00)], 999)[0]!.cents).toBe(START);
    expect(linesFor([], 999)).toEqual([{ id: 'money-1', at: 999, kind: 'added', cents: START, rideId: null }]);
  });
});
