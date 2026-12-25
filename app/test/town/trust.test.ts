import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Call, Calls, ErrorCode } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { addressBytes, fromBase64, join, toBase64, u64 } from '../../src/adapters/town/chain/bytes';
import { commitVote, panelAddress } from '../../src/adapters/town/chain/jury';
import { messageOf } from '../../src/adapters/town/calls';
import { genesisOf } from '../../src/adapters/town/genuine';
import recorded from '../../../town/examples/panels.json';
import { JURY, RIDES } from '../../src/adapters/town/chain/programs';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import { merged } from '../../src/adapters/town/join';
import { freshPart, freshWorld, type World } from '../../src/adapters/town/world';
import { ANA, NEEDS, memoryStorage, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, dollarsData, eventData, rideData, someone, type FakeTown } from './fakeTown';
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
  it('when the town has become wrong while the signature was being saved', async () => {
    const { setItem } = storage;
    let go: (() => void) | null = null;
    let held = false;
    const s = await start();
    storage.setItem = async (key, value) => {
      if (!held && (JSON.parse(value) as World).entries?.some((e) => e.intent?.signature)) {
        held = true;
        await new Promise<void>((done) => { go = done; });
      }
      return setItem(key, value);
    };
    const booking = book(s).then(() => 'booked', (error: { code: string }) => error.code);
    await until(() => go);
    lie('accounts', (t) => ({ ...t, accounts: t.accounts.map((a) => a && { ...a, owner: someone('x') }) }));
    town.pass(1);
    await until(() => s.town.trouble() === 'wrong');
    go!();
    expect(await booking).toBe('not_known_yet');
    expect(town.sent()).toEqual([]);
  });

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

describe('a decision does not wait for ever', () => {
  it('a clock on the wall that is set back does not block the next booking for longer than three minutes', async () => {
    ahead = 3_600_000;
    const s = await start();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    ahead = 0;
    town.pass(1);
    await until(() => saved().entries[0]!.intent!.sentAt <= Date.now());
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet')); // it may still arrive
    ahead = THREE_MINUTES + 5000;
    town.pass(1);
    await until(() => !saved().entries[0]!.intent);
    town.lose = () => null;
    expect((await book(s)).state).toBe('searching');
  });

  it('a town that wants a new signature again and again gets none for an old decision', async () => {
    let again = true;
    const times: number[] = [];
    const s = await start('rider', through(async (call, _ask, next) => {
      if (call === 'send') times.push(ahead);
      return call === 'send' && again ? { json: async () => ({ ok: { sent: 'sign_again' } }) } : next();
    }));
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    for (let minute = 1; minute <= 8; minute += 1) {
      ahead = minute * 60_000;
      town.pass(1);
      await wait(60);
    }
    again = false;
    town.pass(1);
    await wait(200);
    expect(Math.max(...times)).toBeGreaterThanOrEqual(60_000); // it did go on for a while
    expect(Math.max(...times)).toBeLessThanOrEqual(THREE_MINUTES);
    expect(town.rides.size).toBe(0);
    expect(saved().entries[0]!.intent).toBeNull();
    expect((await book(s)).state).toBe('searching'); // the person has decided again
    expect(town.rides.size).toBe(1);
  });

  it('is not signed when the computer has slept while the town was asked for a block', async () => {
    const s = await start('rider', through((call, _ask, next) => { if (call === 'blockhash') ahead += THREE_MINUTES + 5000; return next(); }));
    await expect(book(s)).rejects.toMatchObject(code('no_answer'));
    expect(town.sent()).toEqual([]);
    expect(saved().entries).toEqual([]);
  });

  it('what is signed already is not sent again either', async () => {
    let asleep = false;
    const s = await start('rider', through(async (call, _ask, next) => {
      if (call === 'send' && !asleep) { asleep = true; ahead += THREE_MINUTES + 5000; throw new TypeError('Failed to fetch'); }
      return next();
    }));
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
    town.pass(1);
    await wait(100);
    expect(town.sent()).toEqual([]);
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

  it.each([['a person', false], ['the clock', true]])('the driver is paid 72 hours after %s ended the ride', async (_who, endedByTimeout) => {
    const s = await start();
    const { id } = await book(s);
    const endedAt = 1_800_000_300;
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt, endedByTimeout });
    await until(() => s.network.ride(id)!.state === 'ended');
    const ride = s.network.ride(id)!;
    expect(ride.stateDeadlineAt! - ride.endedAt!).toBe(72 * 3600 * 1000);
  });

  it.each([['before seven days are over', 6, 'wrong'], ['after seven days', 8, null]])('the fixed rule %s', async (_when, days, trouble) => {
    const s = await start();
    const { id } = await book(s);
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    await s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    town.pass(days * 24 * 3600);
    town.settle(id, 'settled', 'fallback', town.driver);
    if (trouble) await until(() => s.town.trouble() === trouble);
    else await until(() => s.network.ride(id)!.state === 'settled');
    expect(s.town.trouble()).toBe(trouble);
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

  it('missing money is noticed also with more rides under way than fit into one question', async () => {
    const s = await start();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    for (let n = 1; n <= 10; n += 1) {
      await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
      ahead += THREE_MINUTES + 5000;
      town.pass(1);
      await until(() => saved().entries.length === n && saved().entries.every((e) => !e.intent));
    }
    await until(() => town.asked.filter((a) => a.call === 'accounts').slice(-2).every((a) => (a.ask as { keys: string[] }).keys.length <= 20));
    expect(s.town.trouble()).toBeNull();
    const { me } = town.asked.find((x) => x.call === 'join')!.ask as { me: string };
    lie('accounts', (t) => ({ ...t, accounts: t.accounts.map((a, i) => (i === 0 ? { owner: a!.owner, data: toBase64(dollarsData(town.mint, me, 5000)) } : a)) }));
    town.pass(1);
    await until(() => s.town.trouble() === 'wrong');
    expect(s.money.free()).toBe(10_000);
    truth();
    town.lose = () => null;
    await until(() => s.town.trouble() === null);
    await s.money.add(700); // and money that comes is not lost sight of
    await until(() => s.money.free() === 10_700);
    expect(s.money.lines().filter((l) => l.kind === 'added').map((l) => l.cents)).toContain(700);
    let first: string | null = null;
    lie('accounts', (t, { keys }) => { // different money in each part of the answer: never taken in
      const cents = (first ??= keys[1]!) === keys[1] ? 10_700 : 90_000;
      return { ...t, accounts: t.accounts.map((a, i) => (i === 0 ? { owner: a!.owner, data: toBase64(dollarsData(town.mint, me, cents)) } : a)) };
    });
    town.pass(1);
    await until(() => s.town.trouble() === 'wrong');
    expect(s.money.free()).toBe(10_700);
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

  it('an empty answer to a sent booking counts as no answer', async () => {
    let n = 0;
    const s = await start('rider', through(async (call, _ask, next) => (call === 'send' && n++ < 9 ? { json: async () => ({ ok: null }) } : next())));
    await expect(book(s)).rejects.toMatchObject(code('not_known_yet'));
  });

  it.each([['no request in it', (item: object) => ({ ...item, request: null })], ['nothing at all', () => null]])('a request with %s is wrong, not silence', async (_what, change) => {
    const s = await start('driver');
    await s.driver.setOnline(true);
    const { ride, told } = town.request();
    lie('news', (t) => ({ ...t, items: t.items.map(change as never) }));
    const troubles = new Set<unknown>();
    s.network.subscribe(() => troubles.add(s.town.trouble()));
    town.say(ride, { what: 'request', request: told });
    await until(() => s.town.trouble() === 'wrong');
    await wait(300);
    expect(troubles.has('gone')).toBe(false);
    expect(s.driver.currentOffer()).toBeNull();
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

describe('"Begin again" after the town was started again', () => {
  const twoTabs = async () => {
    const shared = sharedStorage();
    const link = createLink('http://localhost:8230/town', (url, init) => town.fetch(url, init));
    const one = keep(await begun({ link, ...shared.tab() }));
    await one.saved();
    const tab = async () => keep(await openPhone({ link, ...shared.tab() }));
    const two = await tab();
    await until(() => two.money.free() > 0);
    return { one, two, tab };
  };
  const look = (s: TownServices) => ({ active: s.network.activeRide('rider')?.id ?? null, rides: s.network.myRides('rider').length, free: s.money.free(), held: s.money.held(), trouble: s.town.trouble() });

  it('in one of two tabs: the ride of the old town does not come back in either, also not after a reload', async () => {
    const { one, two, tab } = await twoTabs();
    await book(one);
    await until(() => two.network.activeRide('rider'));
    town.pass(500_000); // the clock of the old town is far ahead of the new one's
    await until(() => [one, two].every((s) => s.practice!.now() > 1_800_000_400_000));
    town = createFakeTown(78);
    await until(() => one.town.trouble() === 'restarted' && two.town.trouble() === 'restarted');
    one.town.startAgain();
    const fresh = { active: null, rides: 0, free: 10_000, held: 0, trouble: null };
    await until(() => [one, two].every((s) => s.town.trouble() === null && s.money.free() === 10_000));
    await wait(300);
    expect([look(one), look(two)]).toEqual([fresh, fresh]);
    for (const s of [one, two]) expect(s.practice!.now()).toBeLessThan(1_800_000_060_000);
    const { id } = await book(one);
    await until(() => two.network.activeRide('rider')?.id === id);
    const [a, b] = [look(one), look(two)];
    expect(a).toEqual({ active: id, rides: 1, free: 9050, held: 950, trouble: null });
    expect(b).toEqual(a);
    await Promise.all([one.saved(), two.saved()]);
    one.stop();
    two.stop();
    const three = await tab();
    await until(() => three.money.free() > 0);
    await wait(100);
    expect(look(three)).toEqual(a);
  });

  it('is not undone by a tab that still says something about the old town', async () => {
    const { one, two } = await twoTabs();
    await book(one);
    await until(() => two.network.activeRide('rider'));
    town = createFakeTown(78);
    await until(() => one.town.trouble() === 'restarted' && two.town.trouble() === 'restarted');
    one.town.startAgain();
    for (let n = 0; n < 40; n += 1) { // each of these saves the whole state of that tab
      two.practice!.setNextTrip(n % 2 ? 'smooth' : 'late_pickup' as never);
      await wait(2);
    }
    await until(() => [one, two].every((s) => s.town.trouble() === null && s.money.free() === 10_000));
    await wait(300);
    expect([one, two].map((s) => s.network.myRides('rider').length)).toEqual([0, 0]);
  });

  it('when it was the same town all the time: the ride is still there, and no second one is booked', async () => {
    let lost = false;
    const s = await start('rider', through((call, _ask, next) => (lost && call !== 'hello' ? Promise.resolve({ json: async () => ({ error: { code: 'no_town' } }) }) : next())));
    const { id } = await book(s);
    lost = true;
    town.pass(1);
    await until(() => s.town.trouble() === 'restarted');
    s.town.startAgain();
    expect(s.town.startingAgain()).toBe(true);
    expect(s.town.trouble()).toBe('restarted'); // until a town has answered
    await wait(100);
    lost = false;
    await until(() => s.town.trouble() === null && !s.town.startingAgain());
    expect(s.network.activeRide('rider')?.id).toBe(id);
    await expect(book(s)).rejects.toMatchObject(code('already_active'));
    expect(town.rides.size).toBe(1);
    expect([s.money.free(), s.money.held()]).toEqual([9050, 950]);
    town = createFakeTown(78); // and if it is really started again later, the person is asked again
    await until(() => s.town.trouble() === 'restarted');
    expect(s.town.startingAgain()).toBe(false);
  });

  it('a town that comes back by itself: the phone goes on with the ride at the car', async () => {
    let lost = false;
    const s = await start('rider', through((call, _ask, next) => (lost && call !== 'hello' ? Promise.resolve({ json: async () => ({ error: { code: 'no_town' } }) }) : next())));
    const { id } = await book(s);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    lost = true;
    town.move(id, 'arrived', town.driver, { arrivedAt: 1_800_000_000 });
    await until(() => s.town.trouble() === 'restarted');
    const said: unknown[] = [];
    s.network.subscribe(() => { if (said.at(-1) !== s.town.trouble()) said.push(s.town.trouble()); });
    lost = false;
    await until(() => s.network.ride(id)!.state === 'in_trip', 4000);
    expect(said.filter((trouble) => trouble !== 'restarted')).toEqual([null]); // and does not say in between that it is gone
  });

  const ana = { signedIn: 'ana', accounts: [{ id: 'ana', contact: '', known: '', address: 'key', part: null }] };

  it('what two tabs know is put together only for one key in one town', () => {
    const world = (change: Partial<World>, address = 'key'): World => ({
      ...freshWorld({ revision: 1, by: 'a', life: 'x' }), signedIn: 'ana', accounts: [{ id: 'ana', contact: '', known: '', address, part: null }], ...change,
    });
    const at = (number: number) => ({ number }) as World['town'];
    const older = world({ town: at(77), entries: [{ id: 'ride' }] as World['entries'] });
    const ids = (newer: World) => { const { town: where, entries } = merged(newer, older); return [where?.number ?? null, entries.map((e) => e.id)]; };
    expect(ids(world({ town: at(77) }))).toEqual([77, ['ride']]);
    expect(ids(world({ town: at(78) }))).toEqual([78, []]);
    expect(ids(world({ town: null }))).toEqual([77, ['ride']]); // a tab that has not joined yet
    expect(ids(world({ town: null }, 'another key'))).toEqual([null, []]);
  });

  it('a decision that only the older of two tabs knows is kept, unless the newer one is through with it', () => {
    const world = (ride: object): World => ({ ...freshWorld({ revision: 1, by: 'a', life: 'x' }), ...ana, entries: [{ id: 'ride', intent: null, tells: [], ...ride }] as unknown as World['entries'] });
    const decided = { intent: { decidedAt: 1000 }, tells: [{ id: 'trip' }], sent: true };
    const now = (newer: object) => merged(world(newer), world(decided)).entries;
    expect(now({})).toEqual([{ id: 'ride', ...decided }]);
    expect(now({ ended: 999 })).toEqual([{ id: 'ride', ended: 999, ...decided }]);
    expect(now({ ended: 1000 })).toEqual([{ id: 'ride', ended: 1000, intent: null, tells: [], sent: true }]);
    expect(now({ intent: { decidedAt: 2000 } })).toEqual([{ id: 'ride', intent: { decidedAt: 2000 }, tells: [], sent: true }]);
  });

  it('what was sent, found on the chain or ended is not forgotten because the other tab has saved more often', () => {
    const world = (ride: object): World => ({ ...freshWorld({ revision: 1, by: 'a', life: 'x' }), ...ana, entries: [{ id: 'ride', account: null, intent: null, tells: [], ...ride }] as unknown as World['entries'] });
    const asked = { intent: { decidedAt: 1000 }, tells: [{ id: 'trip' }] };
    const booked = { account: 'bytes', heldCents: 950, announced: 'what', sent: true, saidYes: true, ended: 1000 };
    const all = merged(world(asked), world(booked));
    expect(all.entries).toEqual([{ id: 'ride', intent: null, tells: [{ id: 'trip' }], ...booked }]);
    expect(merged(all, world(booked))).toBe(all);
    expect(merged(all, world(asked))).toBe(all);
  });

  it('what one tab knows of the cases of others is kept by the other one: an answer, and that a vote was asked for too early', () => {
    const world = (...cases: object[]): World => ({ ...freshWorld({ revision: 1, by: 'a', life: 'x' }), ...ana, cases: cases as World['cases'] });
    const [answered, asked] = [{ id: 'answered', ballot: { vote: 1, salt: '' } }, { id: 'asked', ballot: null }];
    expect(merged(world(), world(answered, asked)).cases).toEqual([answered]);
    expect(merged(world(asked), world(answered)).cases).toEqual([asked, answered]);
    expect(merged(world(answered), world({ ...answered, tooEarly: true })).cases).toEqual([{ ...answered, tooEarly: true }]);
    expect(merged(world({ ...answered, tooEarly: true }), world(answered)).cases).toEqual([{ ...answered, tooEarly: true }]);
    expect(merged(world(), world({ ...answered, closed: true })).cases).toEqual([{ ...answered, closed: true }]);
    expect(merged({ ...world(), givenUp: ['answered'] }, world({ ...answered, closed: true })).cases).toEqual([]); // old ones are taken out, and that is no loss
  });

  it('a booking that one tab has given up does not come back from the other, unless something of it was sent', () => {
    const world = (change: object): World => ({ ...freshWorld({ revision: 1, by: 'a', life: 'x' }), ...ana, ...change });
    const ride = { id: 'ride', account: null, intent: null, tells: [] };
    const [dropped, has, sent] = [world({ givenUp: ['ride'] }), world({ entries: [ride] }), world({ entries: [{ ...ride, sent: true }] })];
    for (const all of [merged(dropped, has), merged(has, dropped)]) expect([all.entries, all.givenUp]).toEqual([[], ['ride']]);
    for (const all of [merged(dropped, sent), merged(sent, dropped)]) expect(all.entries).toEqual(sent.entries);
    for (const [a, b] of [[dropped, has], [dropped, sent], [has, sent], [has, world({})]] as const) { // whoever hears the answer has nothing to add
      expect(merged(merged(a, b), a)).toEqual(merged(a, b));
      const all = merged(b, a);
      expect([merged(all, a) === all, merged(all, b) === all]).toEqual([true, true]);
    }
  });

  it('what another tab knows of somebody is kept also if this one has signed them out', () => {
    const ride = { id: 'ride', account: null, intent: null, tells: [], sent: true };
    const here = { ...freshWorld({ revision: 1, by: 'a', life: 'x' }), ...ana, entries: [ride] } as unknown as World;
    const out = { ...freshWorld({ revision: 2, by: 'b', life: 'x' }), accounts: [{ ...ana.accounts[0]!, part: { ...freshPart(), me: null } }] };
    expect(merged(out, here)).toMatchObject({ signedIn: null, entries: [], accounts: [{ part: { entries: [ride] } }] });
    expect(merged(here, out)).toBe(here);
  });

  it('erasing everything also erases the answers that are still on the phone', async () => {
    const s = await start();
    await s.saved();
    storage.data.set(`${TOWN_KEY}.vote.panel.somebody`, '{}');
    await s.account.reset();
    await s.saved();
    expect([...storage.data.keys()].filter((key) => key.includes('.vote.'))).toEqual([]);
  });

  it('a call of a neighbor is made only for the network that was checked', () => {
    const where = { number: 77, genesis: genesisOf(77), payer: someone('payer') } as NonNullable<World['town']>;
    const call = commitVote(someone('me'), { ride: someone('ride'), disputedAt: 1, round: 0 }, new Uint8Array(32));
    expect(messageOf(call, where, someone('block')).length).toBeGreaterThan(0);
    expect(() => messageOf(call, { ...where, genesis: genesisOf(78) }, someone('block'))).toThrow('Another network');
    expect(() => messageOf(call, { ...where, number: 78 }, someone('block'))).toThrow('Another network');
  });

  it('once a draw was wrong nothing is signed, also when the next answer looks right again', async () => {
    let still = false;
    const pause = (ms: number) => (still ? new Promise<void>(() => {}) : wait(Math.min(ms, 20)));
    const s = keep(await begun({ ...phone(), pause }));
    const { id } = await book(s);
    town.move(id, 'agreeing', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_000, startedAt: 1_800_000_000, endedAt: 1_800_000_000, disputedAt: 1_800_000_000 }, eventData('DisputeOpened', id, addressBytes(town.rides.get(id)!.rider), Uint8Array.of(...new Uint8Array(8))));
    await until(() => s.network.ride(id)?.state === 'agreeing');
    // A panel for this ride, and nobody tells the number of its draw.
    const panel = fromBase64(recorded.steps.drawn.accounts[1]!.data);
    panel.set(join(addressBytes(id), u64(1_800_000_000n)), 8);
    const key = panelAddress({ ride: id, disputedAt: 1_800_000_000, round: 0 });
    lie('accounts', (t, { keys }) => ({ ...t, accounts: t.accounts.map((a, i) => (keys[i] === key ? { owner: JURY, data: toBase64(panel) } : a)) }));
    s.practice!.setSpeed(1); // the app looks at everything again
    await wait(100);
    expect(s.town.trouble()).toBeNull(); // it may still come
    ahead = 31_000;
    s.network.subscribe(() => { still ||= s.town.trouble() === 'draw'; });
    town.pass(1);
    await until(() => s.town.trouble() === 'draw', 4000);
    truth();
    await expect(s.network.concede(id)).rejects.toMatchObject(code('not_genuine'));
    expect(town.rides.get(id)!.state).toBe('agreeing');
  });

  it('writes down when a decision is over, whether it was done or refused', async () => {
    let no = false;
    const s = await start('rider', through(async (call, _ask, next) => (no && call === 'send' ? { json: async () => ({ ok: { sent: 'refused', program: RIDES, error: 6000 } }) } : next())));
    const { id } = await book(s);
    await s.saved();
    const booked = saved().entries[0]!;
    expect(booked).toMatchObject({ intent: null, ended: expect.any(Number) });
    ahead = 1000;
    no = true;
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject(code('not_allowed_now'));
    await s.saved();
    expect(saved().entries[0]).toMatchObject({ intent: null });
    expect(saved().entries[0]!.ended).toBeGreaterThanOrEqual(booked.ended! + 1000);
  });

  it('a tab that is opened at the moment of a booking does not stop it', async () => {
    const ends = await Promise.all(Array.from({ length: 20 }, async (_, i) => { // the ride is saved first, and the decision only after a look at the chain
      const own = createFakeTown();
      const shared = sharedStorage();
      const link = createLink('http://localhost:8230/town', async (url, init) => {
        await wait(init.body.includes('"accounts"') ? 25 : 2);
        return own.fetch(url, init);
      });
      const one = keep(await begun({ link, ...shared.tab() }));
      await one.saved();
      const booking = book(one).then((ride) => ride.state, (error: { code: string }) => error.code);
      await wait(2 * i);
      keep(await openPhone({ link, ...shared.tab() }));
      return `${await booking} ${own.rides.size}`;
    }));
    expect(new Set(ends)).toEqual(new Set(['searching 1']));
  });

  it('is still wanted after a reload before the new town has answered', async () => {
    const s = await start('rider', (url, init) => town.fetch(url, init));
    await book(s);
    town = createFakeTown(78);
    await until(() => s.town.trouble() === 'restarted');
    town.error = 'broken';
    s.town.startAgain();
    await s.saved();
    s.stop();
    expect(saved().entries).toHaveLength(1);
    town.error = null;
    const next = keep(await openPhone(phone((url, init) => town.fetch(url, init))));
    await until(() => next.town.trouble() === null && next.money.free() === 10_000);
    expect(next.network.myRides('rider')).toEqual([]);
    expect(next.account.me()!.firstName).toBe('Ana');
  });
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

  it('looks at the ride first: what has already happened is shown instead of skipped', async () => {
    const s = await start('rider', slowly());
    const { id } = await book(s);
    lie('news', (t) => ({ ...t, changed: [] })); // the page cannot know it
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await wait(100);
    expect(s.network.ride(id)!.state).toBe('searching');
    s.practice!.skipToNextDeadline(id);
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    await wait(300);
    expect(skips).toBe(0);
  });

  it('that failed does not take the next tap with it', async () => {
    const s = await start('rider', through(async (call, _ask, next) => {
      if (call !== 'skip') return next();
      skips += 1;
      await wait(150);
      if (skips === 1) throw new TypeError('Failed to fetch');
      return next();
    }));
    const { id } = await book(s);
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 1);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    s.practice!.skipToNextDeadline(id);
    await until(() => skips === 2, 3000);
  });

  it('works again, however often, once the one before is over', async () => {
    const s = await start('rider', slowly());
    const { id } = await book(s);
    for (let n = 1; n <= 3; n += 1) {
      s.practice!.skipToNextDeadline(id);
      await until(() => skips === n, 3000);
      await wait(500);
      expect(skips).toBe(n);
    }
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
    const both = report.then(() => wait(20)).then(() => s.network.act(id, { type: 'offer', by: 'rider', refundCents: 300 })); // a page takes a moment between the two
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

  const slowSends = (time: number) => {
    let now = 0, most = 0;
    const fetch = through(async (call, _ask, next) => {
      if (call !== 'send') return next();
      now += 1;
      most = Math.max(most, now);
      const answer = await next(); // the town has done it, and the page shows it before the answer is here
      await wait(time);
      now -= 1;
      return answer;
    });
    return { fetch, most: () => most };
  };
  const ended = async (s: TownServices): Promise<string> => {
    const { id } = await book(s);
    town.move(id, 'ended', town.driver, { acceptedAt: 1_800_000_000, arrivedAt: 1_800_000_100, startedAt: 1_800_000_200, endedAt: 1_800_000_300 });
    await until(() => s.network.ride(id)!.state === 'ended');
    return id;
  };

  it('three steps for one ride go out one after the other, whatever the page shows meanwhile', async () => {
    const { fetch, most } = slowSends(150);
    const s = await start('rider', fetch);
    const id = await ended(s);
    const steps: Promise<unknown>[] = [s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null })];
    await until(() => s.network.ride(id)!.state === 'agreeing');
    for (const refundCents of [300, 250]) steps.push(s.network.act(id, { type: 'offer', by: 'rider', refundCents }));
    await Promise.all(steps);
    expect(most()).toBe(1);
    expect(town.sent()).toHaveLength(4);
    expect(s.network.ride(id)!.problem!.offers.map((o) => o.refundCents)).toEqual([300, 250]);
  });

  it('steps that wait go out in the order they were made, whoever looks first', async () => {
    const { fetch } = slowSends(60);
    let looks = 0;
    const uneven = (ms: number) => wait(ms === 20 ? [31, 2, 17, 5, 23][(looks += 1) % 5]! : ms);
    const s = keep(await begun({ ...phone(fetch), pause: uneven }));
    const id = await ended(s);
    const amounts = [290, 280, 270, 260, 250];
    const report = s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    await until(() => s.network.ride(id)!.state === 'agreeing');
    await Promise.all([report, ...amounts.map((refundCents) => s.network.act(id, { type: 'offer', by: 'rider', refundCents }))]);
    expect(s.network.ride(id)!.problem!.offers.map((o) => o.refundCents)).toEqual([300, ...amounts].slice(-s.network.ride(id)!.problem!.offers.length));
    expect(s.network.ride(id)!.problem!.offers.at(-1)!.refundCents).toBe(250); // what counts is what the person said last
  });

  it('a step that waits too long for the one before says so, and nothing of it is sent', async () => {
    let hold = false;
    let go: () => void = () => {};
    const fetch = through(async (call, _ask, next) => {
      const answer = await next();
      if (hold && call === 'send') await new Promise<void>((done) => { go = done; });
      return answer;
    });
    const quick = (ms: number) => (ms === 20 ? new Promise<void>((done) => { setImmediate(done); }) : wait(Math.min(ms, 20)));
    const s = keep(await begun({ ...phone(fetch), pause: quick }));
    const id = await ended(s);
    hold = true;
    const report = s.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: null });
    await until(() => s.network.ride(id)!.state === 'agreeing');
    const late = s.network.act(id, { type: 'offer', by: 'rider', refundCents: 300 }).then(() => 'sent', (error: { code: string }) => error.code);
    expect(await Promise.race([late, wait(3000).then(() => 'still waiting')])).toBe('not_known_yet');
    expect(town.sent()).toHaveLength(2);
    hold = false;
    go();
    await report;
  });
});
