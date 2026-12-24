import { describe, expect, it } from 'vitest';
import { step, type Ride, type RideEvent } from '@blockassist/core';
import { areaOf, publicSpotNear } from '../../src/adapters/geo/areas';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { forgetRider, withoutRiders } from '../../src/adapters/sim/forget';
import { backupKey } from '../../src/adapters/sim/storage';
import { takeOut } from '../../src/adapters/sim/accounts';
import type { Entry, World } from '../../src/adapters/sim/world';
import type { SimServices } from '../../src/adapters/sim';
import { BEA, HOUR, MINUTE, SECOND, driveTo, memoryStorage, onboarded, open, pass, reach, reload, savedWorld, sharedStorage, signIn, until, useFakeTime } from './helpers';

// After a ride the driver's phone keeps no name of the rider, no place and no way, whatever page asks and wherever it is saved.

useFakeTime();

type Storage = ReturnType<typeof memoryStorage>;
const drives = (storage: Storage): Entry[] => savedWorld(storage).entries.filter((e) => e.side === 'driver');

/** Everything about this ride that would tell who the rider is or where they went, as it stands in a saved text. */
function secretsOf({ rider, pickup, dropoff, route }: Ride): string[] {
  const spots = [pickup.at, dropoff.at, route.points[Math.floor(route.points.length / 2)]!];
  return [rider.firstName, rider.id, pickup.name, pickup.detail, dropoff.name, dropoff.detail, ...spots.flat().map(String)].filter(Boolean);
}
const tells = (text: string, secrets: string[]): string[] => secrets.filter((s) => text.includes(s));

async function nothingLeft(s: SimServices, storage: Storage, before: Ride): Promise<void> {
  await s.saved();
  const secrets = secretsOf(before);
  const shown = [s.network.ride(before.id), s.network.myRides('driver'), s.driver.earnings(), s.driver.lastRide(), s.money.lines()];
  expect(tells(JSON.stringify(shown), secrets), 'a page can still show').toEqual([]);
  const { desk } = savedWorld(storage);
  expect(tells(JSON.stringify(drives(storage)), secrets), 'still saved').toEqual([]);
  if (drives(storage).length > 0) expect(desk.at, 'the car stands where a rider was').toEqual(publicSpotNear(desk.at));
}

const drive = async (state: 'on_the_way' | 'arrived' | 'in_trip', storage = memoryStorage()) => {
  const s = await onboarded({ storage }, 'driver');
  const ride = await driveTo(s, state);
  expect(ride.rider.firstName && ride.pickup.name && ride.dropoff.detail).toBeTruthy(); // while it is going on, the driver needs all of it
  return { s, storage, ride };
};
const byDriver = { by: 'driver' } as const;

describe('what a driver’s phone forgets when a ride is over', () => {
  it('after the drop-off: the rider, both places, the way and what the rider needed, in the answer to the tap already', async () => {
    const { s, storage, ride } = await drive('in_trip');
    await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0);
    const ended = await s.network.act(ride.id, { type: 'end', ...byDriver });
    expect(tells(JSON.stringify(ended), secretsOf(ride))).toEqual([]);
    expect(ended.needs).toEqual({ wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false });
    expect(ended.route.points).toEqual([]);
    await nothingLeft(s, storage, ride);
    await reach(s, ride.id, 'settled');
    await nothingLeft(s, storage, ride);
  });

  it('keeps the area the offer named, for both ends, and says nothing of where the ride went', async () => {
    const { s, ride } = await drive('in_trip');
    const ended = await s.network.act(ride.id, { type: 'end', ...byDriver });
    expect(ended.pickup.at).toEqual(areaOf(ride.pickup.at).middle);
    expect(ended.dropoff).toEqual(ended.pickup);
  });

  it('after a ride that was given up, on the way and at the pickup', async () => {
    const early = await drive('on_the_way');
    await early.s.network.act(early.ride.id, { type: 'cancel', ...byDriver });
    await nothingLeft(early.s, early.storage, early.ride);

    const late = await drive('arrived');
    await pass(10 * MINUTE + SECOND);
    await late.s.network.act(late.ride.id, { type: 'cancel', ...byDriver });
    await nothingLeft(late.s, late.storage, late.ride);
  });

  it('after the clock has closed a ride nobody came for', async () => {
    const { s, storage, ride } = await drive('on_the_way');
    await pass(3 * HOUR);
    expect(s.network.ride(ride.id)).toMatchObject({ state: 'cancelled', cancelledBy: 'clock' });
    await nothingLeft(s, storage, ride);
  });

  it('after a safety report: at once before the trip, and only when the car has stopped during it', async () => {
    const early = await drive('arrived');
    await early.s.network.act(early.ride.id, { type: 'safety_report', ...byDriver });
    await nothingLeft(early.s, early.storage, early.ride);

    const { s, storage, ride } = await drive('in_trip');
    const held = await s.network.act(ride.id, { type: 'safety_report', ...byDriver });
    expect(held).toMatchObject({ rider: ride.rider, dropoff: ride.dropoff }); // somebody is still in the car
    await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0);
    await s.network.act(ride.id, { type: 'end', ...byDriver });
    await nothingLeft(s, storage, ride);
  });

  it('of an offer nobody took', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    await s.driver.setOnline(true);
    await until(() => s.driver.currentOffer());
    const declined = s.driver.currentOffer()!.ride;
    await s.driver.declineOffer(declined.id);
    await nothingLeft(s, storage, declined);
    await until(() => s.driver.currentOffer());
    const missed = s.driver.currentOffer()!.ride;
    await until(() => s.driver.currentOffer()?.ride.id !== missed.id);
    await s.saved();
    expect(JSON.stringify(savedWorld(storage).desk)).not.toContain(missed.id);
  });

  it('and the car waits at a public place that is the same for the whole area', async () => {
    const { s, storage, ride } = await drive('in_trip');
    await until(() => s.network.driverPosition(ride.id)!.etaSeconds === 0);
    await s.network.act(ride.id, { type: 'end', ...byDriver });
    await s.saved();
    expect(savedWorld(storage).desk.at).toEqual(publicSpotNear(ride.dropoff.at));
    const [lng, lat] = areaOf(ride.dropoff.at).middle;
    expect(publicSpotNear([lng + 0.001, lat - 0.001])).toEqual(publicSpotNear(ride.dropoff.at));
  });

  it('nothing on the rider’s own phone', async () => {
    const s = await onboarded();
    const { rideTo } = await import('./helpers');
    const { id } = await rideTo(s, 'ended');
    const ride = s.network.ride(id)!;
    expect(ride).toMatchObject({ rider: { firstName: 'Ana' }, pickup: { id: 'practice-home' }, dropoff: { id: 'umc' } });
    expect(ride.route.points.length).toBeGreaterThan(2);
    expect(ride.driver).toMatchObject({ firstName: expect.stringMatching(/./), car: { plate: expect.stringMatching(/./) } });
  });
});

describe('while a problem is open, and after it', () => {
  const problemWith = async (trip: 'short' | 'late') => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    s.practice!.setNextTrip(trip);
    const { id } = await driveTo(s, 'ended');
    await reach(s, id, 'agreeing');
    return { s, storage, id };
  };

  it('the driver still reads what is asked and why, until it is closed', async () => {
    const { s, id, storage } = await problemWith('short');
    const open = s.network.ride(id)!;
    const theirs = open.problem!.statement.rider!;
    expect(theirs).toMatch(/\w/);
    expect(open.rider.firstName).toBe('');
    await s.network.act(id, { type: 'accept_offer', ...byDriver, refundCents: open.problem!.offers[0]!.refundCents });
    const closed = s.network.ride(id)!;
    expect(closed.problem!.statement.rider).toBe(''); // something was said, and it is not kept
    expect(closed.problem!.statementAt.rider).toBe(open.problem!.statementAt.rider);
    await s.saved();
    expect(JSON.stringify(drives(storage))).not.toContain(theirs);
  });

  it('the distance is exact while an amount can depend on it, and to a tenth of a mile afterwards', async () => {
    const { s, id } = await problemWith('short');
    const open = s.network.ride(id)!;
    await s.network.act(id, { type: 'accept_offer', ...byDriver, refundCents: open.problem!.offers[0]!.refundCents });
    const closed = s.network.ride(id)!;
    const tenths = (meters: number) => meters / 160.9344;
    expect(Math.abs(tenths(closed.route.meters) - Math.round(tenths(open.route.meters)))).toBeLessThan(0.01);
    expect(closed.quote.meters).toBe(closed.route.meters);
    expect(closed.route.seconds % 60).toBe(0);
    expect(Math.abs(tenths(open.route.meters) - Math.round(tenths(open.route.meters)))).toBeGreaterThan(0.01); // or this test shows nothing
  });

  it('a lost item: the driver’s note arrives, the answer comes, and both stay after the fare is paid', async () => {
    const s = await onboarded({ script: { riderAfterwards: 'silent' } }, 'driver');
    const { id } = await driveTo(s, 'ended');
    await s.network.act(id, { type: 'report', ...byDriver, kind: 'lost_item', askedCents: null, statement: 'A blue umbrella. Call 702 555 0100.' });
    await until(() => s.network.ride(id)!.problem!.statement.rider);
    const { rider } = s.network.ride(id)!.problem!.statement;
    await reach(s, id, 'settled', 26 * HOUR);
    expect(s.network.ride(id)!.problem!.statement).toEqual({ rider, driver: 'A blue umbrella. Call 702 555 0100.' });
  });
});

describe('what earlier versions have saved', () => {
  /** A driver's world as it was saved before phones forgot: the ride has ended, and everything is still there. */
  async function oldWorld(events: RideEvent[] = [{ type: 'end', by: 'driver', metersFromDropoff: 10 }]): Promise<{ world: World; ride: Ride; storage: Storage }> {
    const { s, storage, ride } = await drive('in_trip');
    await s.saved();
    s.stop();
    const world = savedWorld(storage);
    const entry = world.entries.find((e) => e.side === 'driver')!;
    for (const event of events) {
      const next = step(entry.ride, event, world.clock.at);
      if (!next.ok) throw new Error(next.error);
      entry.ride = next.ride;
    }
    Object.assign(entry, { tasks: [], leg: null });
    world.entries = world.entries.filter((e) => !e.file); // the invented rides that neighbors decide about have places too
    world.desk.at = ride.dropoff.at;
    return { world, ride, storage };
  }

  it('is erased when the app opens, before anybody does anything', async () => {
    for (const events of [undefined, [{ type: 'safety_report', by: 'rider' }, { type: 'end', by: 'driver', metersFromDropoff: 10 }]] as (RideEvent[] | undefined)[]) {
      const { world, ride, storage } = await oldWorld(events);
      storage.data.set(STORAGE_KEY, JSON.stringify(world));
      expect(tells(storage.data.get(STORAGE_KEY)!, secretsOf(ride)).length).toBeGreaterThan(5);
      const s = await open({ storage });
      await nothingLeft(s, storage, ride);
      expect(s.driver.earnings().rides).toHaveLength(1);
    }
  });

  it('is erased for somebody who is signed out, and for whoever was here before there were accounts', async () => {
    const { world, ride, storage } = await oldWorld();
    const part = structuredClone(takeOut(world));
    Object.assign(world, { accounts: world.accounts.map((a) => ({ ...a, part })), signedIn: null, me: null, entries: [], money: [], quotes: [] });
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    const s = await open({ storage });
    await s.saved();
    expect(tells(JSON.stringify(savedWorld(storage).accounts[0]!.part!.entries.filter((e) => e.side === 'driver')), secretsOf(ride))).toEqual([]);

    const older = await oldWorld();
    const { accounts: _a, signedIn: _s, code: _c, unclaimed: _u, waits: _w, last: _l, money: _m, ...before } = older.world;
    older.storage.data.set(STORAGE_KEY, JSON.stringify(before));
    const t = await open({ storage: older.storage });
    await t.saved();
    const { unclaimed } = savedWorld(older.storage);
    expect(unclaimed!.entries.filter((e) => e.side === 'driver')).toHaveLength(1);
    expect(tells(JSON.stringify(unclaimed!.entries.filter((e) => e.side === 'driver')), secretsOf(older.ride))).toEqual([]);
    expect(unclaimed!.desk.at).toEqual(publicSpotNear(older.ride.dropoff.at));
  });

  it('is erased when another tab, still open with the earlier version, saves it again', async () => {
    const { memory, tab } = sharedStorage();
    const mine = tab();
    const s = await onboarded({ storage: mine.storage, watch: mine.watch }, 'driver');
    const { world, ride } = await oldWorld();
    const now = savedWorld(memory as Storage);
    Object.assign(world, { stamp: { ...now.stamp, revision: now.stamp.revision + 50, by: 'other' }, accounts: now.accounts, signedIn: now.signedIn });
    const theirs = tab();
    await theirs.storage.setItem(STORAGE_KEY, JSON.stringify(world));
    await pass(10);
    expect(s.driver.earnings().rides).toHaveLength(1);
    expect(tells(JSON.stringify([s.driver.earnings(), s.network.ride(ride.id)]), secretsOf(ride))).toEqual([]);
    await s.driver.setOnline(true);
    await s.saved();
    expect(tells(JSON.stringify(savedWorld(memory as Storage).entries.filter((e) => e.side === 'driver')), secretsOf(ride))).toEqual([]);
  });

  it('a ride that is still going on is left alone, also after a reload', async () => {
    const { s, storage, ride } = await drive('in_trip');
    const again = await reload(s, { storage });
    expect(again.network.ride(ride.id)).toMatchObject({ rider: ride.rider, dropoff: ride.dropoff });
  });

  it('a copy of damaged data keeps what was paid, and nobody’s name or address', async () => {
    const { world, ride, storage } = await oldWorld();
    Object.assign(world, { serial: 'broken' });
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    const s = await open({ storage });
    await s.saved();
    const copy = storage.data.get(backupKey(STORAGE_KEY))!;
    expect(copy).toContain(ride.id);
    expect(tells(copy, secretsOf(ride))).toEqual([]);
  });

  it('a copy that cannot be read, or was made by an earlier version, does not keep them either', async () => {
    const { world, ride, storage } = await oldWorld();
    const whole = JSON.stringify({ entries: world.entries.filter((e) => e.side === 'driver'), desk: world.desk });
    storage.data.set(STORAGE_KEY, whole.slice(0, -3));
    storage.data.set(backupKey(STORAGE_KEY), JSON.stringify([whole]));
    await (await open({ storage })).saved();
    expect(tells(storage.data.get(backupKey(STORAGE_KEY))!, secretsOf(ride))).toEqual([]);

    const later = await oldWorld();
    later.storage.data.set(backupKey(STORAGE_KEY), JSON.stringify([JSON.stringify(later.world)]));
    await (await open({ storage: later.storage })).saved(); // nothing is damaged this time
    expect(tells(later.storage.data.get(backupKey(STORAGE_KEY))!, secretsOf(later.ride))).toEqual([]);
  });

  it('a copy without drives stays as it was, letter for letter', () => {
    const text = '{"entries":[{"side":"rider","ride":{"pickup":{"name":"Home"}}}], "x": 1';
    expect(withoutRiders(text)).toBe(text);
  });

  it('forgetting twice changes nothing more', async () => {
    const { world } = await oldWorld();
    const entry = world.entries.find((e) => e.side === 'driver')!;
    forgetRider(entry);
    const once = structuredClone(entry);
    forgetRider(entry);
    expect(entry).toEqual(once);
  });

  it('two people on one phone: the second never finds the first one’s riders', async () => {
    const { s, storage, ride } = await drive('in_trip');
    await s.network.act(ride.id, { type: 'end', ...byDriver });
    await s.signIn.signOut();
    await signIn(s, BEA);
    await s.saved();
    const parts = savedWorld(storage).accounts.map((a) => a.part?.entries.filter((e) => e.side === 'driver'));
    expect(tells(JSON.stringify(parts), secretsOf(ride))).toEqual([]);
  });
});
