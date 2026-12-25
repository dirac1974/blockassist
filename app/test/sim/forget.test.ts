import { describe, expect, it, vi } from 'vitest';
import { step, type Ride, type RideEvent } from '@blockassist/core';
import { areaOf, publicSpotNear } from '../../src/adapters/geo/areas';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { forgetRider, passedSince, withoutRiders } from '../../src/adapters/sim/forget';
import { backupKey } from '../../src/adapters/sim/storage';
import { putAway, takeOut } from '../../src/adapters/sim/accounts';
import { freshPart, type Entry, type SetBack, type World } from '../../src/adapters/sim/world';
import { cleanPractice, type SimServices } from '../../src/adapters/sim';
import { BEA, HOUR, MINUTE, SECOND, driveTo, memoryStorage, onboarded, open, pass, reach, reload, rideTo, savedWorld, sharedStorage, signIn, until, useFakeTime } from './helpers';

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
  expect(drives(storage).map((e) => e.number).join(''), 'the rider’s four digits').toBe('');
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
    await pass(72 * HOUR);
    expect(s.network.ride(id)!.state).toBe('settled');
    expect(s.network.ride(id)!.problem!.statement).toEqual({ rider, driver: 'A blue umbrella. Call 702 555 0100.' });
  });
});

describe('somebody who signs out', () => {
  const partOf = (storage: Storage) => savedWorld(storage).accounts[0]!.part!;
  const left = async (s: SimServices, storage: Storage, ride: Ride): Promise<string[]> => {
    await s.saved();
    return tells(JSON.stringify([partOf(storage).entries.filter((e) => e.side === 'driver'), partOf(storage).desk.offer]), secretsOf(ride));
  };
  const away = async (state: 'on_the_way' | 'arrived' | 'in_trip') => {
    const all = await drive(state);
    await all.s.signIn.signOut();
    expect((await left(all.s, all.storage, all.ride)).length).toBeGreaterThan(5); // the ride goes on, and they may come back
    return all;
  };

  it('with an offer open leaves nothing of who asked', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    await s.driver.setOnline(true);
    await until(() => s.driver.currentOffer());
    const { ride } = s.driver.currentOffer()!;
    await s.saved();
    const open_ = savedWorld(storage).desk;
    const now = savedWorld(storage);
    putAway(now, Date.now());
    expect(now.accounts[0]!.part!.desk).toMatchObject({ offer: null, offerEndsAt: null });
    await s.signIn.signOut();
    expect(await left(s, storage, ride)).toEqual([]);

    // An earlier version has left it there.
    s.stop();
    const world = savedWorld(storage);
    world.accounts[0]!.part!.desk = open_;
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    const again = await open({ storage });
    expect(await left(again, storage, ride)).toEqual([]);
    await signIn(again);
    expect(again.driver.currentOffer()).toBeNull();
  });

  it('keeps the pickup until the last clock of the ride is over, and not a minute longer', async () => {
    for (const [state, hours] of [['on_the_way', 2], ['arrived', 2], ['in_trip', 12]] as const) {
      const { s, storage, ride } = await away(state);
      await pass(hours * HOUR - 5 * MINUTE);
      const before = await reload(s, { storage });
      expect((await left(before, storage, ride)).length, `${state}: too early`).toBeGreaterThan(5);
      await pass(7 * MINUTE); // the app is open, and nobody is signed in
      expect(await left(before, storage, ride), `${state}: too late`).toEqual([]);
      expect(partOf(storage).desk.at).toEqual(publicSpotNear(partOf(storage).desk.at));
      await signIn(before);
      expect(['ended', 'settled', 'cancelled']).toContain(before.network.ride(ride.id)!.state);
      before.stop();
    }
  });

  it('forgets it when the app is opened the next day, also with somebody else signed in', async () => {
    const { s, storage, ride } = await away('in_trip');
    await signIn(s, BEA);
    await s.saved();
    s.stop();
    await pass(30 * HOUR);
    const t = await open({ storage });
    await t.saved();
    expect(tells(storage.data.get(STORAGE_KEY)!.replaceAll('practice-home', ''), [ride.rider.firstName, ride.rider.id])).toEqual([]);
    expect(await left(t, storage, ride)).toEqual([]);
  });

  it('a clock that was set back starts the wait again, and does not stretch it by the difference', async () => {
    const { s, storage, ride } = await away('on_the_way');
    await s.saved();
    s.stop();
    vi.setSystemTime(Date.now() - 30 * 24 * HOUR);
    const t = await open({ storage });
    await pass(HOUR);
    expect((await left(t, storage, ride)).length).toBeGreaterThan(5);
    await pass(HOUR + 2 * MINUTE);
    expect(await left(t, storage, ride)).toEqual([]);
  });

  it('a clock that is wrong for a moment costs nobody anything: no time has passed for a rider’s own ride', async () => {
    for (const how of ['signed out', 'in the other mode'] as const) {
      const storage = memoryStorage();
      const s = await onboarded({ storage });
      const { id } = await rideTo(s, 'ended');
      const right = Date.now();
      if (how === 'signed out') {
        await s.signIn.signOut();
        await signIn(s, BEA);
        vi.setSystemTime(right - 48 * HOUR);
        await s.account.update({ firstName: 'Bea' });
        await pass(MINUTE);
      } else {
        await s.saved();
        s.stop();
        vi.setSystemTime(right - 48 * HOUR);
        await cleanPractice(storage, Date.now());
      }
      vi.setSystemTime(right + MINUTE);
      const t = how === 'signed out' ? s : await open({ storage });
      if (how === 'signed out') await signIn(t);
      expect(t.network.ride(id)!.state, how).toBe('ended');
      expect(t.network.ride(id)!.stateDeadlineAt! - t.practice!.now(), how).toBeGreaterThan(23 * HOUR);
      t.stop();
    }
  });

  it('nor for a ride under way, whose pickup stays', async () => {
    const { s, storage, ride } = await away('on_the_way');
    const right = Date.now();
    vi.setSystemTime(right - 48 * HOUR);
    await pass(MINUTE + SECOND);
    vi.setSystemTime(right + MINUTE);
    await pass(MINUTE + SECOND);
    expect((await left(s, storage, ride)).length).toBeGreaterThan(5);
    await pass(2 * HOUR);
    expect(await left(s, storage, ride)).toEqual([]);
  });

  it('the distance stays exact while the rider has not yet said what went wrong', async () => {
    for (const trip of ['short', 'late'] as const) {
      const storage = memoryStorage();
      const s = await onboarded({ storage }, 'driver');
      s.practice!.setNextTrip(trip);
      const { id } = await driveTo(s, 'ended');
      const { route: { meters, seconds }, quote } = s.network.ride(id)!;
      expect(meters % 160.9344).toBeGreaterThan(1);
      await s.signIn.signOut();
      await pass(30 * HOUR);
      await signIn(s);
      const ride = s.network.ride(id)!;
      expect(ride.problem, trip).not.toBeNull();
      expect(ride.route, trip).toMatchObject({ meters, seconds, points: [] });
      expect([ride.quote.meters, ride.quote.seconds], trip).toEqual([quote.meters, quote.seconds]);
      s.stop();
    }
  });

  it('what the rider wrote goes when nothing can be decided any more', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    s.practice!.setNextTrip('short');
    const { id } = await driveTo(s, 'ended');
    await reach(s, id, 'agreeing');
    const theirs = s.network.ride(id)!.problem!.statement.rider!;
    await s.signIn.signOut();
    await pass(6 * 24 * HOUR);
    await s.saved();
    expect(JSON.stringify(partOf(storage))).toContain(theirs);
    await pass(3 * 24 * HOUR);
    await s.saved();
    expect(JSON.stringify(partOf(storage))).not.toContain(theirs);
  });
});

it('time passes only as far as the clock can be believed', () => {
  const at: { setBack?: SetBack } = {};
  const look = (wall: number, from = 1000) => passedSince(from, at, wall);
  expect([look(1000), look(1400)]).toEqual([0, 400]);
  expect([look(500), look(700), look(300), look(600)]).toEqual([0, 200, 0, 300]); // set back, twice: from the earliest
  expect(look(1100)).toBe(100); // right again: only what has passed since the beginning
  expect(look(900)).toBe(0); // set back once more: the earlier times do not count
  expect(look(950, 2000)).toBe(0); // about something else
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

  it('a copy of rides somebody took themselves stays as it was, letter for letter', () => {
    const text = '{"entries":[{"side":"rider","ride":{"pickup":{"name":"Home"}}}], "x": 1}';
    expect(withoutRiders(text)).toBe(text);
  });

  it('in a copy, only what is clearly the person’s own ride stays whole, whatever is broken', async () => {
    const { world, ride } = await oldWorld();
    const secrets = secretsOf(ride);
    const i = world.entries.findIndex((e) => e.side === 'driver');
    const broken: Record<string, (w: Record<string, unknown> & { entries: unknown[] }) => string> = {
      'the side is missing': (w) => { delete (w.entries[i] as { side?: string }).side; return JSON.stringify(w); },
      'the side is another word': (w) => { Object.assign(w.entries[i]!, { side: 'drivr' }); return JSON.stringify(w); },
      'the side is nothing': (w) => { Object.assign(w.entries[i]!, { side: null }); return JSON.stringify(w); },
      'the ride is a text': (w) => { w.entries[i] = JSON.stringify(w.entries[i]); return JSON.stringify(w); },
      'the ride is in pieces': (w) => { w.entries = Object.values(w.entries[i]!); return JSON.stringify(w); },
      'the list has another name': (w) => { Object.assign(w, { entires: w.entries }); w.entries = []; return JSON.stringify(w); },
      'the list has another name, and the ride is a text': (w) => { Object.assign(w, { entires: [JSON.stringify(w.entries[i])] }); w.entries = []; return JSON.stringify(w); },
      'the list is a text': (w) => { Object.assign(w, { entries: ride.pickup.detail }); return JSON.stringify(w); },
      'it is cut off': (w) => JSON.stringify(w).slice(0, -3),
      'it is cut off, with spaces': (w) => JSON.stringify(w, null, 1).slice(0, -3),
      'it is cut off, with spaces everywhere': (w) => JSON.stringify(w, null, 1).replaceAll('":', '" :').replace(/"name"/g, '"by" : "x", "name"').slice(0, -3),
      'it is cut off inside a word': (w) => { const text = JSON.stringify(w); return text.slice(0, text.lastIndexOf(ride.dropoff.detail) + 9); },
    };
    for (const [what, how] of Object.entries(broken)) {
      const text = how(structuredClone(world) as never);
      expect(tells(text, secrets).length, what).toBeGreaterThan(0);
      const copy = withoutRiders(text);
      expect(tells(copy, [...secrets, ride.dropoff.detail.slice(0, 9)]), what).toEqual([]);
      expect(withoutRiders(copy), what).toBe(copy);
      if (what.endsWith('everywhere')) expect(copy).toContain('"stamp" : {'); // names of fields are told from words
    }
    expect(withoutRiders(JSON.stringify(world))).toContain(ride.id);
  });

  it('forgetting twice changes nothing more', async () => {
    const { world } = await oldWorld();
    const entry = world.entries.find((e) => e.side === 'driver')!;
    forgetRider(entry);
    const once = structuredClone(entry);
    forgetRider(entry);
    expect(entry).toEqual(once);
  });

  it('is erased while the app is in the other mode', async () => {
    const { world, ride, storage } = await oldWorld();
    const { s: _s, storage: other, ride: going } = await drive('on_the_way');
    await _s.saved();
    _s.stop();
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    storage.data.set(backupKey(STORAGE_KEY), JSON.stringify([JSON.stringify(world)]));
    await cleanPractice(storage, Date.now());
    expect(tells(JSON.stringify(drives(storage)) + storage.data.get(backupKey(STORAGE_KEY))!, secretsOf(ride))).toEqual([]);
    expect(savedWorld(storage)).toMatchObject({ signedIn: world.signedIn, stamp: world.stamp, me: { firstName: 'Ana' } });

    await cleanPractice(other, Date.now()); // under way: it stays, until its clocks are over
    expect(tells(JSON.stringify(drives(other)), secretsOf(going)).length).toBeGreaterThan(5);
    const under = other.data.get(STORAGE_KEY)!;
    await cleanPractice(other, Date.now() + 3 * HOUR);
    expect(tells(JSON.stringify(drives(other)), secretsOf(going))).toEqual([]);

    const away = JSON.parse(under) as World; // the same for somebody who is signed out
    putAway(away, Date.now());
    other.data.set(STORAGE_KEY, JSON.stringify(away));
    const hersNow = () => JSON.stringify(savedWorld(other).accounts[0]!.part!.entries.filter((e) => e.side === 'driver'));
    await cleanPractice(other, Date.now());
    expect(tells(hersNow(), secretsOf(going)).length).toBeGreaterThan(5);
    await cleanPractice(other, Date.now() + 3 * HOUR);
    expect(tells(hersNow(), secretsOf(going))).toEqual([]);

    // Somebody else has used the phone since: her drives are in her part, and one part cannot be read.
    const [me] = world.accounts;
    const { version, stamp, accounts, signedIn, code, waits, last, unclaimed, ...part } = structuredClone(world);
    const broken = { ...me!, id: 'account-broken', known: `${me!.known}x`, part: { ...structuredClone(part), entries: [...part.entries, 5] } };
    storage.data.delete(backupKey(STORAGE_KEY));
    storage.data.set(STORAGE_KEY, JSON.stringify({ ...world, ...freshPart(Date.now()), signedIn: null, accounts: [{ ...me!, part }, broken] }));
    await cleanPractice(storage, Date.now());
    const [hers, bad] = savedWorld(storage).accounts;
    expect(hers!.part!.entries.some((e) => e.side === 'driver')).toBe(true);
    expect(tells(JSON.stringify(hers!.part!.entries), secretsOf(ride))).toEqual([]);
    expect(bad!.part).toBeNull();
    const aside = storage.data.get(backupKey(STORAGE_KEY))!;
    expect(aside).toContain('account-broken');
    expect(tells(aside, secretsOf(ride))).toEqual([]);

    // A note about the clock that cannot be read costs nobody their rides, and the wait begins again.
    const odd = JSON.parse(under) as World;
    putAway(odd, Date.now());
    Object.assign(odd.accounts[0]!.part!, { setBack: { from: odd.accounts[0]!.part!.clock.realAt, to: 'x' } });
    other.data.set(STORAGE_KEY, JSON.stringify(odd));
    await cleanPractice(other, Date.now() - 48 * HOUR);
    expect(savedWorld(other).accounts[0]!.part!.setBack!.to).toBe(Date.now() - 48 * HOUR);

    const half = JSON.stringify(world).slice(0, -3);
    storage.data.set(STORAGE_KEY, half);
    await cleanPractice(storage, Date.now());
    expect(tells(storage.data.get(STORAGE_KEY)!, secretsOf(ride))).toEqual([]);

    storage.data.set(STORAGE_KEY, JSON.stringify(world));
    let looks = 0;
    const busy = { ...storage, getItem: async (key: string) => ((looks += key === STORAGE_KEY ? 1 : 0) > 1 && key === STORAGE_KEY ? 'newer' : storage.getItem(key)) };
    await cleanPractice(busy, Date.now());
    expect(storage.data.get(STORAGE_KEY)).toBe(JSON.stringify(world)); // another tab has saved meanwhile: nothing is written over it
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
