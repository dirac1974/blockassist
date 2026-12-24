import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Call, Calls, ErrorCode } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { toBase64 } from '../../src/adapters/town/chain/bytes';
import { RIDES } from '../../src/adapters/town/chain/programs';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import type { World } from '../../src/adapters/town/world';
import { ANA, NEEDS, memoryStorage, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, dollarsData, rideData, someone, type FakeTown } from './fakeTown';
import { TRIP, begun, book, openPhone, until, type Phone } from './phone';

// What a town could gain by not telling the truth: a fare paid twice, a ride that vanishes, a signature it should not get.

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
const THREE_MINUTES = 3 * 60_000;

let town: FakeTown;
let storage: ReturnType<typeof memoryStorage>;
let ahead = 0; // of the clock on the wall
const open: TownServices[] = [];
const through = (change: (call: Call, ask: unknown, next: () => ReturnType<Fetch>) => ReturnType<Fetch>): Fetch => (url, init) => {
  const { call, ask } = JSON.parse(init.body) as { call: Call; ask: unknown };
  return change(call, ask, () => town.fetch(url, init));
};
const phone = (fetch: Fetch = town.fetch): Phone => ({ link: createLink('http://localhost:8230/town', fetch), storage, realNow: () => Date.now() + ahead });
const keep = (s: TownServices): TownServices => { open.push(s); return s; };
const start = async (mode: 'rider' | 'driver' = 'rider', fetch?: Fetch) => keep(await begun(phone(fetch), mode));
const saved = (): World => JSON.parse(storage.data.get(TOWN_KEY)!) as World;
const truth = () => { town.lie = (_call, _ask, answer) => answer; };
const lie = <C extends Call>(at: C, change: (answer: Calls[C]['answer'], ask: Calls[C]['ask']) => unknown) => {
  town.lie = (call, ask, answer) => ((call as string) === at ? change(answer as never, ask as never) : answer) as never;
};
const showsRide = (id: string, account: (ride: ChainRide) => object | null) => lie('accounts', (t, { keys }) => ({
  ...t, accounts: t.accounts.map((a, i) => (keys[i] === id ? account(town.rides.get(id)!) : a)),
}));
const as = (change: Partial<ChainRide>) => (ride: ChainRide) => ({ owner: RIDES, data: toBase64(rideData({ ...ride, ...change })) });
const code = (what: string) => ({ code: what });

beforeEach(() => { town = createFakeTown(); storage = memoryStorage(); ahead = 0; });
afterEach(() => { for (const s of open.splice(0)) s.stop(); });

describe('a booking that was sent is never forgotten', () => {
  const answersOnce = (reply: object) => {
    let n = 0;
    return through(async (call, _ask, next) => {
      const answer = await next();
      return call === 'send' && n++ === 0 ? { json: async () => reply } : answer;
    });
  };
  it.each<[string, object]>([
    ...(['not_now', 'not_ours', 'no_town', 'bad_request'] satisfies ErrorCode[]).map((c): [string, object] => [c, { error: { code: c } }]),
    ['refused', { ok: { sent: 'refused', program: RIDES, error: 6000 } }],
  ])('it has arrived and the town answers "%s": the ride is there, once', async (_name, reply) => {
    const s = await start('rider', answersOnce(reply));
    expect((await book(s)).state).toBe('searching');
    await expect(book(s)).rejects.toMatchObject(code('already_active'));
    expect(town.rides.size).toBe(1);
    expect(s.money.held()).toBe(950);
  });

  it('it has arrived, and the town refuses it and hides it: the missing money gives it away, nothing else is booked, and it turns up by itself', async () => {
    const s = await start();
    town.lie = (call, _ask, answer) => (call === 'send' ? { sent: 'refused', program: RIDES, error: 6000 }
      : call === 'accounts' ? { ...answer, accounts: (answer as Calls['accounts']['answer']).accounts.map((a) => (a?.owner === RIDES ? null : a)) } : answer) as never;
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    expect(s.town.trouble()).toBe('wrong');
    await expect(book(s)).rejects.toMatchObject(code('not_genuine'));
    truth();
    town.pass(1);
    await until(() => s.network.activeRide('rider')?.state === 'searching');
    expect(town.rides.size).toBe(1);
  });

  it('it is refused and is not on the chain: not sent again, and another booking has to wait until it cannot arrive any more', async () => {
    let sends = 0;
    const s = await start('rider', through((call, _ask, next) => (call === 'send' && sends++ === 0
      ? Promise.resolve({ json: async () => ({ ok: { sent: 'refused', program: RIDES, error: 6000 } }) }) : next())));
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    town.pass(1);
    await wait(100);
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    expect(sends).toBe(1);
    ahead = THREE_MINUTES - 5000;
    town.pass(1);
    await wait(100);
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    ahead = THREE_MINUTES + 5000;
    town.pass(1);
    await until(() => saved().entries.every((e) => !e.intent));
    expect((await book(s)).state).toBe('searching');
    expect(s.network.myRides('rider')).toHaveLength(1);
  });

  it('it arrives after three minutes of silence: it is seen although the town does not mention it, and no second one is booked', async () => {
    const s = await start();
    let block = true;
    town.lose = (call) => (block && call === 'send' ? 'question' : null);
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    const [late] = town.sent();
    ahead = THREE_MINUTES + 5000;
    await until(() => saved().entries.length === 1 && !saved().entries[0]!.intent);
    block = false;
    lie('news', (t) => ({ ...t, changed: [] }));
    await phone().link.ask('send', late!);
    await until(() => s.network.activeRide('rider')?.state === 'searching');
    await expect(book(s)).rejects.toMatchObject(code('already_active'));
    expect(town.rides.size).toBe(1);
    expect([s.money.free(), s.money.held()]).toEqual([9050, 950]);
    await s.saved();
    s.stop();
    const next = keep(await openPhone(phone()));
    expect((await until(() => next.network.activeRide('rider'))).state).toBe('searching');
  });

  it('it arrives while the next one is being booked: that one does not go out', async () => {
    let landing = false;
    const s = await start('rider', through(async (call, _ask, next) => {
      if (landing && call === 'accounts') {
        landing = false;
        await phone().link.ask('send', town.sent()[0]!);
      }
      return next();
    }));
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    ahead = THREE_MINUTES + 5000;
    await until(() => !saved().entries[0]!.intent);
    town.lose = () => null;
    lie('news', (t) => ({ ...t, changed: [] }));
    const { quote, pickupMinutes } = await s.network.quote(TRIP.pickup, TRIP.dropoff, NEEDS);
    landing = true;
    await expect(s.network.book({ ...TRIP, needs: NEEDS, quoteId: quote.id, pickupMinutes })).rejects.toMatchObject(code('already_active'));
    expect(town.rides.size).toBe(1);
    expect(s.network.myRides('rider')).toHaveLength(1);
  });

  it('it has arrived, the answers are lost, and the town wants a new signature: the first one counts', async () => {
    let sends = 0;
    const s = await start('rider', through(async (call, _ask, next) => {
      if (call === 'accounts' && sends === 1) throw new TypeError('Failed to fetch');
      if (call !== 'send') return next();
      sends += 1;
      if (sends === 2) return { json: async () => ({ ok: { sent: 'sign_again' } }) };
      const answer = await next();
      if (sends === 1) throw new TypeError('Failed to fetch');
      return answer;
    }));
    await book(s).catch(() => {});
    await until(() => s.network.activeRide('rider')?.state === 'searching');
    expect(town.rides.size).toBe(1);
    expect(s.network.myRides('rider')).toHaveLength(1);
  });

  it.each(['blockhash', 'tell'] as const)('two tabs send the same booking, one is slow at "%s": both show the one ride', async (slow) => {
    const shared = sharedStorage();
    let n = 0;
    const sent = new Set<string>();
    const link = createLink('http://localhost:8230/town', through(async (call, ask, next) => {
      if (call === slow) await wait(n++ === 0 ? 400 : 5);
      if (call === 'send') sent.add((ask as { message: string }).message);
      return next();
    }));
    const one = keep(await begun({ link, ...shared.tab() }));
    await one.saved();
    const two = keep(await openPhone({ link, ...shared.tab() }));
    await until(() => two.money.free() > 0);
    const wakes = setInterval(() => town.pass(0), 10);
    try {
      expect((await book(one)).state).toBe('searching');
      await until(() => two.network.activeRide('rider')?.state === 'searching');
    } finally {
      clearInterval(wakes);
    }
    expect(town.rides.size).toBe(1);
    expect(sent.size).toBe(1); // one signed message, whichever tab sends it
    expect([one, two].map((s) => [s.money.free(), s.money.held()])).toEqual([[9050, 950], [9050, 950]]);
  });

  it('is saved before it leaves, also on a phone that saves slowly', async () => {
    const { setItem } = storage;
    storage.setItem = async (key, value) => { await wait(30); return setItem(key, value); };
    const s = await start();
    let known: string | null | undefined;
    town.lose = (call) => {
      if (call === 'send') known ??= saved().entries[0]?.intent?.signature ?? null;
      return null;
    };
    await book(s);
    expect(known).toBe(town.sent()[0]!.signature);
  });
});

describe('nothing is signed or sent', () => {
  it('while something is wrong with the town, also not on the second try', async () => {
    const s = await start();
    const { id } = await book(s);
    const troubles: unknown[] = [];
    town.lie = (call, _ask, answer) => {
      if (call === 'send') { troubles.push(s.town.trouble()); return { sent: 'sign_again' } as never; }
      if (troubles.length > 0 && call === 'accounts') return { ...answer, accounts: (answer as Calls['accounts']['answer']).accounts.map((a) => a && { ...a, owner: someone('x') }) } as never;
      return answer;
    };
    const signed = town.sent().length;
    const blocks = () => town.asked.filter((a) => a.call === 'blockhash').length; // every signature needs one
    const before = blocks();
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject(code('not_known_yet'));
    await wait(300);
    expect(troubles).toEqual([null]);
    expect(blocks()).toBe(before + 1);
    expect(town.sent()).toHaveLength(signed + 1);
    expect(s.town.trouble()).toBe('wrong');
  });

  it('for somebody who has signed out, and an answer that comes after that is not taken in', async () => {
    let slow = false;
    const s = await start('rider', through(async (call, _ask, next) => {
      if (slow && call === 'accounts') await wait(80);
      return next();
    }));
    slow = true;
    town.pass(1);
    const booking = book(s).catch(() => {});
    await until(() => s.network.activeRide('rider') === null && saved().entries.length > 0);
    await s.signIn!.signOut();
    await booking;
    await wait(200);
    expect(town.sent()).toEqual([]);
    expect([s.money.free(), saved().freeCents]).toEqual([0, 0]);
  });

  it('for what the ride no longer allows: the app looks before it signs', async () => {
    const s = await start();
    const { id } = await book(s);
    lie('news', (t) => ({ ...t, changed: [], items: [] })); // the town does not mention that the trip has begun
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    town.move(id, 'arrived', town.driver, { arrivedAt: 1_800_000_000 });
    town.move(id, 'in_trip', town.rider, { startedAt: 1_800_000_000 });
    const { length } = town.sent();
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject(code('not_allowed_now'));
    expect(town.sent()).toHaveLength(length);
  });

  it('for a step that got no answer for three minutes: the person decides again', async () => {
    const s = await start();
    const { id } = await book(s);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 }); // nobody waits longer than three minutes for a driver
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject(code('not_known_yet'));
    ahead = THREE_MINUTES + 5000;
    town.pass(1);
    await until(() => !saved().entries[0]!.intent);
    const { length } = town.sent();
    town.lose = () => null;
    town.pass(1);
    await wait(100);
    expect(town.sent()).toHaveLength(length);
    expect(s.network.ride(id)!.state).toBe('on_the_way');
    expect((await s.network.act(id, { type: 'cancel', by: 'rider' })).state).toBe('cancelled');
  });

  it('for a fare that does not follow from the way, although it is booked and in the terms', async () => {
    const s = await start('driver');
    await s.driver.setOnline(true);
    const { ride, told } = town.request(undefined, { fareCents: 5000 });
    town.say(ride, { what: 'request', request: told });
    await until(() => town.asked.some((a) => a.call === 'accounts' && (a.ask as { keys: string[] }).keys.includes(ride)));
    await wait(60);
    expect(s.driver.currentOffer()).toBeNull();
  });
});

describe('the past stays', () => {
  const [early, late] = [1_800_000_000, 1_800_000_050];
  it.each<[string, (ride: ChainRide) => object | null]>([
    ['the ride as it was before', as({ state: 'booked', acceptedAt: null })],
    ['the state of before', as({ state: 'booked' })],
    ['a step that never happened', as({ state: 'arrived', acceptedAt: null, arrivedAt: late })],
    ['another time for a step', as({ acceptedAt: early + 1 })],
    ['another time for the booking', as({ bookedAt: early - 500 })],
  ])('a town that shows %s is wrong', async (_what, account) => {
    const s = await start();
    const { id } = await book(s);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: early });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    const before = s.network.ride(id);
    showsRide(id, account);
    town.move(id, 'on_the_way', town.driver);
    await until(() => s.town.trouble() === 'wrong');
    expect(s.network.ride(id)).toEqual(before);
    truth();
    await until(() => s.town.trouble() === null);
    expect(s.network.ride(id)).toEqual(before);
  });

  it('money that is gone without a ride for it is noticed, and money that comes is not', async () => {
    const s = await start();
    await s.money.add(2000);
    await until(() => s.money.free() === 12_000);
    expect(s.town.trouble()).toBeNull();
    lie('accounts', (t) => ({ ...t, accounts: t.accounts.map((a, i) => (i === 0 ? { owner: a!.owner, data: toBase64(dollarsData(town.mint, (town.asked.find((x) => x.call === 'join')!.ask as { me: string }).me, 100)) } : a)) }));
    await expect(book(s)).rejects.toMatchObject(code('not_genuine'));
    expect(s.money.free()).toBe(12_000);
    expect(town.sent()).toEqual([]);
  });

  it.each([['the dollars', { mint: someone('other dollars') }], ['the payer', { payer: someone('other payer') }], ['the calendar', { screenOffset: 86_400_000 }]])('a town that changes %s is another one', async (_what, change) => {
    const s = await start();
    await book(s);
    await s.saved();
    s.stop();
    lie('join', (t) => ({ ...t, ...change }));
    const next = keep(await openPhone(phone()));
    await until(() => next.town.trouble() === 'wrong');
    await expect(book(next)).rejects.toMatchObject(code('not_genuine'));
    expect(town.sent()).toHaveLength(1);
  });

  it('"wrong" stays until the town has proved everything again, whatever news comes in between', async () => {
    const s = await start();
    const { id } = await book(s);
    await wait(100); // it is waiting for news now
    const joins = () => town.asked.filter((a) => a.call === 'join').length;
    const before = joins();
    showsRide(id, () => null);
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject(code('not_genuine'));
    truth();
    let proved: number | null = null;
    s.network.subscribe(() => { if (s.town.trouble() === null) proved ??= joins(); });
    town.pass(1);
    await until(() => s.town.trouble() === null);
    expect(proved).toBe(before + 1);
  });
});

describe('what the town says is looked at before it is saved', () => {
  it.each<[string, (t: Calls['findDriver']['answer']) => unknown]>([
    ['with an address that is none', (t) => ({ ...t, driver: 'nope' })],
    ['who is the rider', (t) => ({ ...t, driver: (town.asked.find((a) => a.call === 'join')!.ask as { me: string }).me })],
    ['without a car', (t) => ({ ...t, person: { ...t!.person, car: null } })],
    ['from nowhere', (t) => ({ ...t, approach: { points: 'x', meters: 'a', seconds: 'b' } })],
  ])('a driver %s', async (_what, change) => {
    const s = await start();
    lie('findDriver', change);
    await expect(book(s)).rejects.toMatchObject(code('not_genuine'));
    expect(saved().quotes).toEqual([]);
    truth();
    await until(() => s.town.trouble() === null);
    expect((await book(s)).state).toBe('searching');
  });

  it('news in another shape', async () => {
    const s = await start();
    const { id } = await book(s);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    town.say(id, { what: 'problem', kind: 'made_up', askedCents: 'x', words: { en: { a: 1 }, es: null } } as never);
    await until(() => s.town.trouble() === 'wrong');
    await s.saved();
    expect(saved().entries[0]).toMatchObject({ report: null, said: [] });
    s.stop();
    expect(keep(await openPhone(phone())).network.ride(id)!.state).toBe('on_the_way');
  });
});

describe('damage on the phone', () => {
  async function damaged(change: (world: World) => void): Promise<TownServices> {
    const s = await start();
    await book(s);
    await s.saved();
    s.stop();
    const world = saved();
    change(world);
    storage.data.set(TOWN_KEY, JSON.stringify(world));
    return keep(await openPhone(phone()));
  }
  const another = (world: World) => { world.accounts.push({ ...world.accounts[0]!, id: 'account-2', known: 'x', part: { me: null, entries: 5 } as never }); };

  it('to one person’s part takes nothing from the one who is signed in', async () => {
    const s = await damaged(another);
    expect(s.network.activeRide('rider')?.state).toBe('searching');
    expect(s.account.me()!.firstName).toBe('Ana');
    expect(storage.data.get(`${TOWN_KEY}.damaged`)).toContain('account-2');
    await until(() => s.money.free() === 9050);
    await s.account.update({ firstName: 'Ana' });
    await s.saved();
    expect(saved().accounts).toMatchObject([{}, { id: 'account-2', part: null }]);
  });

  it('to the part of the one who is signed in signs them out, and leaves account and key', async () => {
    const s = await damaged((world) => { world.entries = 5 as never; });
    expect(s.signIn!.session()).toBeNull();
    expect(s.signIn!.returning()).toBe(true);
    expect([...storage.data.keys()].filter((k) => k.includes('testkey'))).toHaveLength(1);
  });

  it('is erased with everything else when starting over', async () => {
    const s = await damaged((world) => { another(world); world.accounts = world.accounts.slice(1); }); // the key of an account nobody knows any more
    storage.data.set('blockassist-town.on', 'yes');
    await s.account.reset();
    await s.saved();
    expect([...storage.data.keys()].filter((k) => k.includes('testkey') || k.includes('damaged'))).toEqual([]);
    expect(storage.data.get('blockassist-town.on')).toBe('yes');
  });
});

it('a town that is full says so, sends nothing, and lets the person in once there is room', async () => {
  let full = true;
  const fetch = through(async (call, _ask, next) => (call === 'join' && full ? { json: async () => ({ error: { code: 'full' } }) } : next()));
  const s = keep(await openPhone(phone(fetch)));
  await signIn(s, ANA);
  await s.account.update({ firstName: 'Ana', onboarded: true, mode: 'rider' });
  await until(() => s.town.trouble() === 'full');
  await expect(book(s)).rejects.toMatchObject(code('town_full'));
  full = false;
  await until(() => s.town.trouble() === null && s.money.free() === 10_000);
  expect((await book(s)).state).toBe('searching');
});

describe('an answer that takes long to check', () => {
  it('does not put back what a newer answer has said meanwhile', async () => {
    let waiting: (() => void) | null = null;
    let hold = false;
    const s = await start('rider', through(async (call, _ask, next) => {
      const answer = await next();
      if (hold && call === 'history') {
        hold = false;
        await new Promise<void>((go) => { waiting = go; });
      }
      return answer;
    }));
    const first = (await book(s)).id;
    town.move(first, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(first)!.state === 'ended');
    const second = (await book(s)).id;
    hold = true;
    town.settle(first, 'settled', 'clock', town.driver); // how it ended has to be asked, and that takes long
    await until(() => waiting);
    town.move(second, 'on_the_way', town.driver, { acceptedAt: 1_800_000_400 });
    s.practice!.skipToNextDeadline(second); // reads everything again, and faster
    await until(() => s.network.ride(second)!.state === 'on_the_way');
    const seen: string[] = [];
    const stop = s.network.subscribe(() => seen.push(s.network.ride(second)!.state));
    waiting!();
    await wait(200);
    stop();
    expect(seen.filter((state) => state !== 'on_the_way')).toEqual([]);
    expect(s.network.ride(second)!.state).toBe('on_the_way');
    expect(s.town.trouble()).toBeNull();
  });
});

describe('"Skip ahead"', () => {
  let skips = 0;
  const slowly = () => through(async (call, _ask, next) => {
    if (call === 'skip') {
      skips += 1;
      await wait(150);
    }
    return next();
  });
  beforeEach(() => { skips = 0; });

  it('counts a tap on the new page although the skip before is not quite over', async () => {
    const s = await start('rider', slowly());
    const { id } = await book(s);
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 1);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 }); // the page shows it before the skip has come back
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 2);
  });

  it('that is still ending does not go on when the driver has just arrived', async () => {
    const s = await start('driver', slowly());
    await s.driver.setOnline(true);
    const { ride, told } = town.request();
    town.say(ride, { what: 'request', request: told });
    await until(() => s.driver.currentOffer());
    await s.driver.acceptOffer(ride);
    s.practice!.skipToNextDeadline(ride);
    await until(() => skips === 1);
    expect((await s.network.act(ride, { type: 'driver_arrives', by: 'driver' })).state).toBe('arrived');
    await wait(500);
    expect(skips).toBe(1); // more would take the ten minutes at the pickup away
  });

  /** Something is told that changes the ride, but nothing a person can see. */
  const unseen = (id: string) => town.say(id, { what: 'stopped', metersFromDropoff: 40 });
  const ended = async (link: Parameters<typeof start>[1]) => {
    const s = await start('rider', link);
    const { id } = await book(s);
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    return { s, id };
  };

  it('is not swallowed by news that no page shows', async () => {
    let slow = false;
    const { s, id } = await ended(through(async (call, _ask, next) => {
      if (call === 'skip') skips += 1;
      if (slow && call === 'accounts') await wait(150);
      return next();
    }));
    const before = JSON.stringify(s.network.ride(id));
    slow = true;
    s.practice!.skipToNextDeadline(id);
    unseen(id);
    await until(() => JSON.stringify(s.network.ride(id)) !== before);
    expect(skips).toBe(0);
    await until(() => skips > 0);
  });

  it('goes on past such news, until there is something to see', async () => {
    const only = () => [...town.rides.keys()][0]!;
    const { s, id } = await ended(through(async (call, _ask, next) => {
      if (call === 'skip') {
        skips += 1;
        if (skips < 3) unseen(only());
        else town.settle(only(), 'settled', 'clock', town.driver);
      }
      return next();
    }));
    s.practice!.skipToNextDeadline(id);
    await until(() => s.network.ride(id)!.state === 'settled');
    await wait(100);
    expect(skips).toBe(3);
  });

  it('stops at the words of the driver, which are only in the news, also when the news is slow', async () => {
    let id = '';
    const s = await start('rider', through(async (call, ask, next) => {
      if (call === 'skip') {
        skips += 1;
        if (skips === 1) town.say(id, { what: 'words', words: { en: 'I was on time.', es: 'Llegué a tiempo.' } });
      }
      const answer = await next();
      if (call === 'news' && (ask as { wait: boolean }).wait) await wait(300);
      return answer;
    }));
    ({ id } = await book(s));
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    await s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    s.practice!.skipToNextDeadline(id);
    await until(() => s.network.ride(id)!.problem!.statement.driver);
    await wait(400);
    expect(skips).toBe(1); // it is the person's turn now
  });

  it('counts the last of three quick taps, which is for the page of now', async () => {
    const s = await start('rider', slowly());
    const { id } = await book(s);
    s.practice!.skipToNextDeadline(id);
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 1);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 2);
  });

  it('takes a double tap as one', async () => {
    const s = await start('rider', slowly());
    const { id } = await book(s);
    s.practice!.skipToNextDeadline(id);
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 1);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    await wait(400);
    expect(skips).toBe(1);
  });
});

describe('a report and the amount asked for, one after the other', () => {
  it('a tap on "Skip ahead" between the two waits until both are sent, and then counts', async () => {
    const calls: string[] = [];
    let sends = 0;
    const s = await start('rider', through(async (call, _ask, next) => {
      if (call === 'skip') calls.push(`skip after ${sends}`);
      if (call === 'send') {
        await wait(sends >= 1 ? 150 : 0);
        const answer = await next();
        sends += 1;
        return answer;
      }
      return next();
    }));
    const { id } = await book(s);
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    const report = s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    const both = report.then(() => s.network.act(id, { type: 'offer', by: 'rider', refundCents: 300 }));
    await until(() => s.network.ride(id)!.state === 'agreeing');
    s.practice!.skipToNextDeadline(id);
    await both;
    await until(() => calls.length > 0);
    expect(calls[0]).toBe('skip after 3'); // the booking, the report, the amount
  });

  it('a quick next step waits for the one before instead of saying that nobody knows whether it arrived', async () => {
    let slow = false;
    const s = await start('rider', through(async (call, _ask, next) => {
      const answer = await next();
      if (slow && call === 'send') await wait(200); // the town has it, and the page may show it before this answer is here
      return answer;
    }));
    const { id } = await book(s);
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    slow = true;
    const report = s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    await until(() => s.network.ride(id)!.state === 'agreeing');
    const drop = s.network.concede(id);
    expect(await drop).toMatchObject({ state: 'settled' });
    await report;
  });
});
