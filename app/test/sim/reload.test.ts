import type { Ride } from '@blockassist/core';
import { describe, expect, it, vi } from 'vitest';
import { createSimServices, type SimServices } from '../../src/adapters/sim';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { HOUR, MINUTE, PLACE, SECOND, START, book, driveTo, memoryStorage, onboarded, open, pass, reach, reload, rideTo, savedWorld, seeded, stateOf, until, useFakeTime } from './helpers';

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
  'panel, being seated': async (s) => s.network.act((await riderStates.agreeing!(s)).id, { type: 'ask_panel', by: 'rider' }),
  'panel, voting': async (s) => {
    const { id } = await riderStates['panel, being seated']!(s);
    await until(() => s.network.ride(id)!.problem!.panel!.phase === 'voting');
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
    expect((await s.driver.acceptOffer()).id).toBe(offer.ride.id);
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
    'no driver where there must be one': (good) => {
      const world = JSON.parse(good);
      Object.assign(world.entries.at(-1).ride, { state: 'panel', driver: null, problem: { offers: [] }, stateDeadlineAt: 5 });
      return JSON.stringify(world);
    },
  };
  for (const [name, break_] of Object.entries(damage)) {
    it(`starts clean with ${name}`, async () => {
      const storage = memoryStorage();
      const s = await onboarded({ storage });
      await rideTo(s, 'in_trip');
      await s.saved();
      s.stop();
      storage.data.set(STORAGE_KEY, break_(storage.data.get(STORAGE_KEY)!));
      const again = await open({ storage });
      expect(again.account.me()).toBeNull();
      expect(again.network.myRides('rider')).toEqual([]);
      await again.account.update({ firstName: 'Ana', onboarded: true });
      await rideTo(again, 'on_the_way');
    });
  }

  it('still works when nothing can be read or written', async () => {
    const fail = () => Promise.reject(new Error('quota'));
    const s = await onboarded({ storage: { getItem: fail, setItem: fail, removeItem: fail } });
    await rideTo(s, 'ended');
    await s.account.reset();
    expect(s.account.me()).toBeNull();
  });

  it('writes in order, also when the phone is slow', async () => {
    const memory = memoryStorage();
    let delay = 900;
    const slow = { ...memory, setItem: async (k: string, v: string) => { delay = Math.max(0, delay - 300); await new Promise((r) => setTimeout(r, delay)); await memory.setItem(k, v); } };
    const s = await onboarded({ storage: slow });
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

  it('leaves the chosen language alone', async () => {
    const storage = memoryStorage();
    storage.data.set('blockassist.language', 'es');
    const s = await onboarded({ storage });
    await s.account.reset();
    await s.saved();
    expect(storage.data.get('blockassist.language')).toBe('es');
  });

  it('ignores answers that belong to the time before', async () => {
    const waiting: (() => void)[] = [];
    const slowRouter = { route: () => new Promise<never>((_, reject) => { waiting.push(() => reject(new Error('late'))); }) };
    const base = await open();
    base.stop();
    const s = await createSimServices({ storage: memoryStorage(), random: seeded(1), realNow: Date.now, places: base.places, locator: base.locator, router: slowRouter });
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
