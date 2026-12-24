import type { Ride } from '@blockassist/core';
import { describe, expect, it, vi } from 'vitest';
import { createSimServices, type SimServices } from '../../src/adapters/sim';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { readWorld } from '../../src/adapters/sim/readWorld';
import { withoutRiders } from '../../src/adapters/sim/forget';
import { SavedDataUnreadable, backupKey, copiesIn } from '../../src/adapters/sim/storage';
import { createOpener } from '../../src/state/opener';
import type { Script } from '../../src/adapters/sim';
import type { World } from '../../src/adapters/sim/world';
import { ANA, BEA, HOUR, MINUTE, PLACE, SECOND, START, book, driveTo, memoryStorage, onboarded, open, pass, reach, reload, rideTo, savedWorld, seeded, seededBytes, signIn, skipToPanel, stateOf, until, useFakeTime } from './helpers';

useFakeTime();

type Storage = ReturnType<typeof memoryStorage>;

const riderStates: Record<string, (s: SimServices) => Promise<Ride>> = {
  searching: (s) => book(s),
  on_the_way: (s) => rideTo(s, 'on_the_way'),
  arrived: (s) => rideTo(s, 'arrived'),
  in_trip: (s) => rideTo(s, 'in_trip'),
  ended: (s) => rideTo(s, 'ended'),
  agreeing: async (s) => {
    const { id } = await rideTo(s, 'ended');
    return s.network.act(id, { type: 'report', by: 'rider', kind: 'wrong_route', askedCents: 300, statement: null });
  },
  'panel, before the draw': async (s) => s.network.act((await riderStates.agreeing!(s)).id, { type: 'ask_panel', by: 'rider' }),
  'panel, being seated': async (s) => {
    const { id } = await riderStates['panel, before the draw']!(s);
    skipToPanel(s, id, 'seating');
    return s.network.ride(id)!;
  },
  'panel, voting': async (s) => {
    const { id } = await riderStates['panel, being seated']!(s);
    skipToPanel(s, id, 'voting');
    return s.network.ride(id)!;
  },
};

/** What everything looks like from outside. */
const picture = (s: SimServices, id: string) => JSON.stringify([
  s.network.ride(id), s.network.riderPin(id), s.network.driverPosition(id), s.network.myRides('rider'), s.network.myRides('driver'),
  s.driver.online(), s.driver.currentOffer(), s.practice!.riderSays(id), s.review.cases(), s.review.credits(), s.review.community(), s.account.me(),
]);

describe('closing and opening the app', () => {
  for (const [state, go] of Object.entries(riderStates)) {
    it(`changes nothing and loses nothing: ${state}`, async () => {
      const storage = memoryStorage();
      const s = await onboarded({ storage, script: { answers: 'silent' } });
      const { id } = await go(s);
      await pass(500);
      const before = picture(s, id);
      const again = await reload(s, { storage, seed: 2, script: { answers: 'silent' } });
      expect(picture(again, id)).toBe(before);
      if (['searching', 'on_the_way', 'arrived', 'in_trip'].includes(stateOf(again, id)!)) await reach(again, id, 'ended');
      again.practice!.setSpeed(60);
      await reach(again, id, 'settled', 3 * HOUR);
    });

    it(`catches up on everything that happened while it was closed: ${state}`, async () => {
      const storage = memoryStorage();
      const s = await onboarded({ storage, script: { answers: 'silent' } });
      const { id } = await go(s);
      await s.saved();
      s.stop();
      vi.setSystemTime(Date.now() + 9 * 24 * HOUR);
      const again = await open({ storage, seed: 3 });
      const ride = again.network.ride(id)!;
      expect(ride.state).toBe('settled');
      expect(ride.settlement!.refundCents + ride.settlement!.driverCents).toBe(ride.quote.totalCents);
      const times = [ride.bookedAt, ride.acceptedAt, ride.arrivedAt, ride.startedAt, ride.endedAt, ride.settlement!.at] as number[];
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(ride.settlement!.at).toBeLessThan(START + 9 * 24 * HOUR); // when it happened, not when the app opened
    });
  }

  it('keeps an offer and a drive', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage }, 'driver');
    await s.driver.setOnline(true);
    await until(() => s.driver.currentOffer());
    const offer = s.driver.currentOffer()!;
    s = await reload(s, { storage, seed: 4 });
    expect(s.driver.currentOffer()).toEqual(offer);
    expect((await s.driver.acceptOffer(offer.ride.id)).id).toBe(offer.ride.id);
    await s.network.act(offer.ride.id, { type: 'driver_arrives', by: 'driver' });
    await until(() => s.practice!.riderSays(offer.ride.id));
    const digits = s.practice!.riderSays(offer.ride.id)!;
    s = await reload(s, { storage, seed: 5 });
    expect(s.practice!.riderSays(offer.ride.id)).toBe(digits);
    expect((await s.driver.tryPin(offer.ride.id, digits)).ok).toBe(true);
  });

  it('looks for offers and cases again if it was closed while looking', async () => {
    const storage = memoryStorage();
    let s = await onboarded({ storage }, 'driver');
    await s.driver.setOnline(true);
    for (let i = 0; i < 12; i++) {
      await pass(900);
      s = await reload(s, { storage, seed: 10 + i });
    }
    await until(() => s.driver.currentOffer());
    await until(() => s.review.cases().length === 2);
  });

  it('comes back after a year away, even at the highest speed', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage }, 'driver');
    await s.driver.setOnline(true);
    await driveTo(s, 'ended');
    s.practice!.setSpeed(60);
    await s.saved();
    s.stop();
    vi.setSystemTime(Date.now() + 365 * 24 * HOUR);
    const again = await open({ storage });
    expect(again.network.myRides('driver')[0]!.state).toBe('settled');
    again.practice!.setSpeed(1);
    await until(() => again.driver.currentOffer(), 15 * MINUTE);
  });
});

async function savedRide() {
  const storage = memoryStorage();
  const s = await onboarded({ storage });
  await s.account.update({ people: [{ name: 'Quentin', phone: '555 0100' }] });
  await rideTo(s, 'in_trip');
  await s.saved();
  s.stop();
  return { storage, good: storage.data.get(STORAGE_KEY)! };
}

describe('storage', () => {
  const damage: Record<string, (good: string) => string> = {
    'not JSON': () => '{"version":1,',
    'empty text': () => '',
    null: () => 'null',
    'a list': () => '[]',
    'another version': (good) => good.replace('"version":1', '"version":2'),
    'half a file': (good) => good.slice(0, good.length / 2),
    'a ride in an unknown state': (good) => good.replace('"state":"in_trip"', '"state":"flying"'),
    'a clock that is not a number': (good) => JSON.stringify({ ...JSON.parse(good), clock: { at: null, realAt: 'x', speed: 1 } }),
    'rides that are not rides': (good) => JSON.stringify({ ...JSON.parse(good), entries: [{ side: 'rider' }] }),
    'a planned step that cannot be': (good) => {
      const world = JSON.parse(good);
      world.entries.find((e: { side: string }) => e.side === 'rider').tasks = [{ at: 1, do: 'vote', neighbor: 'neighbor-1' }]; // there is no panel
      return JSON.stringify(world);
    },
    'no driver where there must be one': (good) => {
      const world = JSON.parse(good);
      Object.assign(world.entries.at(-1).ride, { state: 'panel', driver: null, problem: { offers: [] }, stateDeadlineAt: 5 });
      return JSON.stringify(world);
    },
  };
  const onlyHers = ['a ride in an unknown state', 'a clock that is not a number', 'rides that are not rides', 'a planned step that cannot be', 'no driver where there must be one'];
  for (const [name, break_] of Object.entries(damage)) {
    it(`starts clean with ${name}`, async () => {
      const storage = memoryStorage();
      const s = await onboarded({ storage });
      await rideTo(s, 'in_trip');
      await s.saved();
      s.stop();
      const good = storage.data.get(STORAGE_KEY)!;
      storage.data.set(STORAGE_KEY, break_(good));
      const again = await open({ storage });
      expect(again.account.me()).toBeNull();
      expect(again.network.myRides('rider')).toEqual([]);
      const copies = copiesIn(storage.data.get(backupKey(STORAGE_KEY)) ?? null); // kept, not lost
      expect(copies).toHaveLength(break_(good) ? 1 : 0);
      if (onlyHers.includes(name)) expect(JSON.parse(copies[0]!)).toMatchObject({ contact: again.signIn.session()?.contact ?? '(•••) •••-0134', part: { me: { firstName: 'Ana' } } });
      else expect(copies.join()).toBe(withoutRiders(break_(good)));
      if (name === 'another version') expect(copies[0]).toContain('"dropoff":{"id":"umc"'); // her own ride stays whole
      await signIn(again);
      await again.account.update({ firstName: 'Ana', onboarded: true });
      await rideTo(again, 'on_the_way');
    });
  }

  /** Every field in here is on some screen or in some rule. */
  const parts: Record<string, (ride: Ride) => object> = {
    ride: (r) => r, driver: (r) => r.driver!, car: (r) => r.driver!.car, rider: (r) => r.rider, needs: (r) => r.needs, pickup: (r) => r.pickup, quote: (r) => r.quote,
    problem: (r) => r.problem!, statement: (r) => r.problem!.statement, settlement: (r) => r.settlement!,
  };
  const spare = ['formulaVersion', 'concededBy']; // never read, or not always there
  const added = ['held', 'statementAt']; // missing in rides from earlier versions
  it('puts a ride aside if any one of its fields is missing or of the wrong kind', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const { id } = await rideTo(s, 'ended');
    await s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 100, statement: 'x' });
    await s.network.concede(id);
    await s.saved();
    const good = storage.data.get(STORAGE_KEY)!;
    expect(readWorld(good, START)!.damaged).toEqual([]);
    const at = savedWorld(storage).entries.findIndex((e) => e.ride.id === id);
    let checked = 0;
    for (const [name, part] of Object.entries(parts)) {
      for (const field of Object.keys(part(savedWorld(storage).entries[at]!.ride)).filter((f) => !spare.includes(f))) {
        for (const wrong of added.includes(field) ? [{ odd: true }] : [undefined, { odd: true }]) {
          const world = savedWorld(storage);
          Object.assign(part(world.entries[at]!.ride), { [field]: wrong });
          expect(readWorld(JSON.stringify(world), START)!.damaged, `${name}.${field} = ${JSON.stringify(wrong)}`).toHaveLength(1);
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    for (const wrong of [
      { state: 'safety_hold', held: null }, // on hold since when?
      { held: { from: 'ended', at: 1, by: 'rider' } }, // on hold, but settled
      { state: 'safety_hold', held: { from: 'in_trip', at: 1, by: 'rider' }, endedAt: null, stateDeadlineAt: null }, // a trip that could go on forever
    ]) {
      const world = savedWorld(storage);
      Object.assign(world.entries[at]!.ride, wrong);
      expect(readWorld(JSON.stringify(world), START)!.damaged, JSON.stringify(wrong)).toHaveLength(1);
    }
  });

  it('opens rides from before holds and statements had their own fields', async () => {
    for (const state of ['on_the_way', 'in_trip', 'ended'] as const) {
      const storage = memoryStorage();
      const s = await onboarded({ storage });
      const { id } = await rideTo(s, state);
      if (state === 'ended') await s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 100, statement: 'x' });
      const { problem } = await s.network.act(id, { type: 'safety_report', by: 'rider' });
      await s.saved();
      s.stop();
      const old = savedWorld(storage);
      for (const e of old.entries) {
        delete (e.ride as Partial<Ride>).held;
        if (e.ride.problem) delete (e.ride.problem as Partial<Ride['problem'] & object>).statementAt;
        if (e.ride.id === id) e.ride.stateDeadlineAt = null;
      }
      storage.data.set(STORAGE_KEY, JSON.stringify(old));
      const again = await open({ storage });
      const held = again.network.ride(id)!;
      expect(held).toMatchObject({ state: 'safety_hold', held: { by: 'rider', at: problem!.reportedAt }, settlement: null, problem: { statementAt: { rider: null, driver: null } } });
      expect(again.network.activeRide('rider')).toBeNull();
      expect((await book(again)).state).toBe('searching');
      again.stop();
    }
  });

  it('says when nothing can be saved, and when it works again', async () => {
    const memory = memoryStorage();
    let full = false;
    const s = await onboarded({ storage: { ...memory, setItem: (k, v) => (full ? Promise.reject(new Error('quota')) : memory.setItem(k, v)) } });
    await s.saved();
    let told = 0;
    s.account.subscribe(() => { told += 1; });
    expect(s.account.notSaved()).toBe(false);
    full = true;
    await s.account.update({ firstName: 'Bea' });
    const before = told;
    await s.saved();
    expect(s.account.notSaved()).toBe(true);
    expect(told).toBe(before + 1);
    full = false;
    await s.account.update({ firstName: 'Cid' });
    await s.saved();
    expect(s.account.notSaved()).toBe(false);
    expect((await reload(s, { storage: memory })).account.me()!.firstName).toBe('Cid');
  });

  it('never writes over data it could not read, and opens it as soon as it can', async () => {
    const { storage, good } = await savedRide();
    let broken = true;
    const written: string[] = [];
    const shaky = {
      getItem: (k: string) => (broken ? Promise.reject(new Error('busy')) : storage.getItem(k)),
      setItem: (k: string, v: string) => { written.push(k); return storage.setItem(k, v); },
      removeItem: (k: string) => { written.push(k); return storage.removeItem(k); },
      getAllKeys: storage.getAllKeys,
    };
    const opener = createOpener((startClean) => open({ storage: shaky, startClean }));
    const failed = expect(opener.open()).rejects.toBeInstanceOf(SavedDataUnreadable);
    await pass(MINUTE);
    await failed;
    expect(written).toEqual([]);
    expect(storage.data.get(STORAGE_KEY)).toBe(good);
    broken = false;
    const s = await opener.open(); // "Try again"
    expect(s.account.me()).toMatchObject({ firstName: 'Ana', people: [{ name: 'Quentin' }] });
    expect(await opener.open()).toBe(s);
  });

  it('gets over a short hiccup without bothering anybody', async () => {
    const { storage } = await savedRide();
    let failures = 2;
    const opening = open({ storage: { ...storage, getItem: (k) => (failures-- > 0 ? Promise.reject(new Error('busy')) : storage.getItem(k)) } });
    await pass(2 * SECOND);
    expect((await opening).account.me()!.firstName).toBe('Ana');
  });

  it('does not wait forever for storage that never answers', async () => {
    const failed = expect(open({ storage: { ...memoryStorage(), getItem: () => new Promise(() => {}) } })).rejects.toBeInstanceOf(SavedDataUnreadable);
    await pass(20 * SECOND);
    await failed;
  });

  it('leaves damaged data where it is if it cannot be put aside', async () => {
    for (const break_ of [damage['half a file']!, damage['a planned step that cannot be']!]) {
      const { storage, good } = await savedRide();
      const damaged = break_(good);
      storage.data.set(STORAGE_KEY, damaged);
      const full = { ...storage, setItem: (k: string, v: string) => (k === STORAGE_KEY ? storage.setItem(k, v) : Promise.reject(new Error('quota'))) };
      await expect(open({ storage: full })).rejects.toBeInstanceOf(SavedDataUnreadable);
      await pass(MINUTE);
      expect(storage.data.get(STORAGE_KEY)).toBe(damaged);
    }
  });

  it('erases everything, also the damaged copy, when the person chooses to start over', async () => {
    const { storage, good } = await savedRide();
    storage.data.set(backupKey(STORAGE_KEY), good);
    const unreadable = { ...storage, getItem: () => Promise.reject(new Error('busy')) };
    const s = await open({ storage: unreadable, startClean: true });
    expect(s.account.me()).toBeNull();
    await s.saved();
    expect([...storage.data.values()].join()).not.toContain('Quentin');
    await signIn(s);
    await s.account.update({ firstName: 'Bea' });
    expect((await reload(s, { storage })).account.me()!.firstName).toBe('Bea');
    storage.data.set(backupKey(STORAGE_KEY), good);
    const again = await open({ storage });
    await again.account.reset();
    expect([...storage.data.values()].join()).not.toContain('Quentin');
  });

  it('still works after starting over when nothing can be read or written', async () => {
    const fail = () => Promise.reject(new Error('quota'));
    const s = await onboarded({ storage: { getItem: fail, setItem: fail, removeItem: fail, getAllKeys: fail }, startClean: true });
    await rideTo(s, 'ended');
    await s.account.reset();
    expect(s.account.me()).toBeNull();
  });

  it('writes in order, also when the phone is slow', async () => {
    const memory = memoryStorage();
    let delay = 0;
    const slow = { ...memory, setItem: async (k: string, v: string) => { delay = Math.max(0, delay - 300); if (delay > 0) await new Promise((r) => setTimeout(r, delay)); await memory.setItem(k, v); } };
    const s = await onboarded({ storage: slow });
    delay = 1200;
    for (const firstName of ['Bea', 'Cid', 'Dora']) await s.account.update({ firstName });
    await pass(3 * SECOND);
    expect(savedWorld(memory).me!.firstName).toBe('Dora');
  });

  it('does not grow without end', async () => {
    const storage: Storage = memoryStorage();
    const s = await onboarded({ storage });
    for (let i = 0; i < 60; i++) await s.network.act((await rideTo(s, 'on_the_way')).id, { type: 'cancel', by: 'rider' });
    await s.saved();
    expect(s.network.myRides('rider')).toHaveLength(60);
    expect(storage.data.get(STORAGE_KEY)!.length).toBeLessThan(400_000);
  });
});

describe('damage to what is kept of one person', () => {
  const copies = (storage: Storage) => copiesIn(storage.data.get(backupKey(STORAGE_KEY)) ?? null);
  const CRASH: Script = { typesNumber: () => { throw new TypeError('something nobody thought of'); } };

  /** Ana with a ride whose driver is coming, and Bea, who is signed in. */
  async function two() {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const { id } = await rideTo(s, 'on_the_way');
    await signIn(s, BEA);
    await s.account.update({ firstName: 'Bea', onboarded: true });
    await s.money.add(20_00);
    await s.saved();
    s.stop();
    return { storage, id };
  }
  const change = (storage: Storage, work: (world: World) => void) => {
    const world = savedWorld(storage);
    work(world);
    storage.data.set(STORAGE_KEY, JSON.stringify(world));
  };
  const hers = (world: World, contact: string) => world.accounts.find((a) => a.contact.includes(contact))!;

  it('takes nothing from the others, whoever is signed in', async () => {
    const { storage, id } = await two();
    const [address, good] = [hers(savedWorld(storage), '0134').address, storage.data.get(STORAGE_KEY)!];
    change(storage, (w) => { hers(w, '0134').part!.clock.at = 'x' as never; });
    let s = await open({ storage, seed: 2 });
    expect([s.account.me()!.firstName, s.money.free()]).toEqual(['Bea', 120_00]);
    expect(copies(storage).map((c) => JSON.parse(c).part.me.firstName)).toEqual(['Ana']);
    expect(await signIn(s)).toEqual({ isNew: true });
    expect([s.account.me(), s.network.ride(id), s.money.free(), s.money.accountNumber()]).toEqual([null, null, 100_00, address]);
    s.stop();

    storage.data.set(STORAGE_KEY, good);
    change(storage, (w) => { w.money[0]!.cents = 0.5; });
    s = await open({ storage, seed: 3 });
    expect([s.signIn.session(), s.signIn.returning()]).toEqual([null, true]);
    expect(copies(storage).map((c) => JSON.parse(c).part.me.firstName)).toEqual(['Ana', 'Bea']); // the first copy is still there
    expect(await signIn(s)).toEqual({ isNew: false });
    expect(s.network.ride(id)).not.toBeNull();
    expect(await signIn(s, BEA)).toEqual({ isNew: true });
  });

  it('is found before a planned step meets a ride it cannot work with', async () => {
    const { storage } = await two();
    const damaged = () => readWorld(storage.data.get(STORAGE_KEY)!, Date.now())!.damaged.length;
    const good = storage.data.get(STORAGE_KEY)!;
    expect(damaged()).toBe(0);
    for (const step of ['answer', 'answer_note', 'no_draw', 'seat', 'vote'] as const) {
      change(storage, (w) => { hers(w, '0134').part!.entries.find((e) => e.side === 'rider')!.tasks = [{ at: Date.now() + HOUR, do: step }]; });
      expect(damaged(), step).toBe(1);
      storage.data.set(STORAGE_KEY, good);
    }
    change(storage, (w) => { Object.assign(hers(w, '0134').part!.entries.find((e) => e.side === 'rider')!, { driver: null, tasks: [{ at: Date.now() + HOUR, do: 'accept' }] }); });
    expect(damaged(), 'accept').toBe(1);
  });

  it('leaves out an account that nobody could find again, and what belongs to nobody', async () => {
    const { storage } = await two();
    change(storage, (w) => { delete (hers(w, '0134') as Partial<World['accounts'][number]>).known; w.code = { odd: true } as never; w.waits = 7 as never; w.last = 7 as never; w.unclaimed = { odd: true } as never; });
    const s = await open({ storage, seed: 2 });
    expect(s.account.me()!.firstName).toBe('Bea');
    expect([s.signIn.pending(), copies(storage).length]).toEqual([null, 2]);
    expect(await signIn(s)).toEqual({ isNew: true });
  });

  it('keeps no full number or address in a copy, however little of the text is left', async () => {
    const storage = memoryStorage();
    const s = await open({ storage });
    await s.signIn.start({ kind: 'email', value: 'bea@example.com' });
    await s.saved();
    s.stop();
    const good = storage.data.get(STORAGE_KEY)!;
    const at = good.indexOf('bea@');
    for (const text of [good.replace('"version":1', '"version":2'), good.slice(0, at + 6), good.slice(0, at + 40)]) {
      storage.data.set(STORAGE_KEY, text);
      (await open({ storage })).stop();
    }
    expect(copies(storage)).toHaveLength(3);
    expect(storage.data.get(backupKey(STORAGE_KEY))).not.toContain('bea@');
  });

  it('keeps a copy from an earlier version, without the number in it', async () => {
    const { storage, good } = await savedRide();
    storage.data.set(backupKey(STORAGE_KEY), '{"version":0,"code":{"contact":{"kind":"phone","value":"702 555 0134"}}}');
    storage.data.set(STORAGE_KEY, good.slice(0, 50));
    await open({ storage });
    expect(copies(storage)).toEqual(['{"version":0,"code":{"contact":{"kind":"phone","value":""}}}', good.slice(0, 50)]);
  });

  it('is found also when only using it fails: on opening the app', async () => {
    const { storage, id } = await two();
    const s = await open({ storage, seed: 2 });
    await signIn(s);
    expect(stateOf(s, id)).toBe('on_the_way');
    await s.saved();
    s.stop();
    await pass(HOUR);
    const again = await open({ storage, seed: 3, script: CRASH });
    expect([again.signIn.session(), again.signIn.returning(), copies(storage).length]).toEqual([null, true, 1]);
    expect(await signIn(again)).toEqual({ isNew: true });
    expect(await signIn(again, BEA)).toEqual({ isNew: false });
    expect(again.money.free()).toBe(120_00);
  });

  it('is found also when only using it fails: on signing in', async () => {
    const { storage, id } = await two();
    let full = false;
    const phone = { ...storage, setItem: (k: string, v: string) => (full && k === backupKey(STORAGE_KEY) ? Promise.reject(new Error('quota')) : storage.setItem(k, v)) };
    const s = await open({ storage: phone, seed: 2, script: CRASH });
    await pass(HOUR);
    const { practiceCode } = await s.signIn.start(ANA);
    full = true;
    await expect(s.signIn.confirm(practiceCode!)).rejects.toMatchObject({ code: 'phone_trouble' });
    expect([s.signIn.session()!.contact, s.account.me()!.firstName, s.money.free()]).toEqual(['b•••@example.com', 'Bea', 120_00]); // nothing has changed
    full = false;
    expect(await s.signIn.confirm(practiceCode!)).toEqual({ isNew: true });
    expect([s.account.me(), s.network.ride(id), s.money.free()]).toEqual([null, null, 100_00]);
    expect(copies(storage).map((c) => JSON.parse(c).part.me.firstName)).toEqual(['Ana']);
  });
});

describe('starting over', () => {
  it('forgets everything, in memory and in storage', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    await s.account.update({ firstName: 'Zebulon', people: [{ name: 'Quentin', phone: '555 0100' }], savedPlaces: [PLACE('umc')] });
    s.practice!.setSpeed(60);
    await rideTo(s, 'in_trip');
    await s.account.reset();
    const empty = (x: SimServices) => {
      expect(x.account.me()).toBeNull();
      expect(x.network.activeRide('rider')).toBeNull();
      expect(x.network.myRides('rider')).toEqual([]);
      expect(x.review.cases()).toEqual([]);
      expect(x.review.credits()).toBe(0);
      expect(x.practice!.speed()).toBe(1);
      expect(x.driver.online()).toBe(false);
    };
    empty(s);
    await s.saved();
    expect([...storage.data.values()].join()).not.toMatch(/Zebulon|Quentin|555/);
    empty(await reload(s, { storage }));
  });

  it('erases what any screen has saved, but not the language or the data of others', async () => {
    const kept = { 'blockassist.language': 'es', 'other.app': 'x' };
    const personal = { 'blockassist.trip': '{"to":"Quentin"}', 'blockassist.driver.seen': 'ride-1', [backupKey(STORAGE_KEY)]: 'Quentin' };
    for (const way of ['on the page', 'when nothing opens'] as const) {
      const storage = memoryStorage();
      const s = await onboarded({ storage });
      await s.saved();
      for (const [key, value] of Object.entries({ ...kept, ...personal })) storage.data.set(key, value);
      if (way === 'on the page') await s.account.reset();
      else {
        s.stop();
        await open({ storage, startClean: true });
      }
      await pass(SECOND);
      expect(Object.fromEntries([...storage.data].filter(([key]) => key !== STORAGE_KEY))).toEqual(kept);
    }
  });

  it('still erases its own data if the phone cannot list the keys', async () => {
    const memory = memoryStorage();
    const storage = { ...memory, getAllKeys: () => Promise.reject(new Error('busy')) };
    const s = await onboarded({ storage });
    memory.data.set(backupKey(STORAGE_KEY), 'Quentin');
    await s.account.reset();
    await s.saved();
    expect([...memory.data.keys()]).toEqual([STORAGE_KEY]);
    expect(savedWorld(memory).me).toBeNull();
  });

  it('opens an account saved before ids were given, with its rides', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage });
    const { id } = await rideTo(s, 'ended');
    await s.saved();
    s.stop();
    const old = savedWorld(storage);
    storage.data.set(STORAGE_KEY, JSON.stringify({ ...old, me: { ...old.me, id: undefined } }).replaceAll(old.me!.id, 'me'));
    const again = await open({ storage });
    expect(again.account.me()).toMatchObject({ id: 'me', firstName: 'Ana' });
    expect(again.network.ride(id)!.rider.id).toBe('me');
  });

  it('ignores answers that belong to the time before', async () => {
    const waiting: (() => void)[] = [];
    const slowRouter = { route: () => new Promise<never>((_, reject) => { waiting.push(() => reject(new Error('late'))); }) };
    const base = await open();
    base.stop();
    const s = await createSimServices({ storage: memoryStorage(), random: seeded(1), randomBytes: seededBytes(1), realNow: Date.now, places: base.places, locator: base.locator, router: slowRouter });
    await signIn(s);
    await s.account.update({ firstName: 'Ana', onboarded: true });
    await s.driver.setOnline(true);
    const price = s.network.quote(PLACE('home'), PLACE('umc'), { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false });
    const refused = expect(price).rejects.toMatchObject({ code: 'started_over' });
    await pass(8 * SECOND);
    await s.account.reset();
    waiting.forEach((go) => go());
    await pass(MINUTE);
    await refused;
    expect(s.driver.currentOffer()).toBeNull();
    expect(s.review.cases()).toEqual([]);
    s.stop();
  });
});
