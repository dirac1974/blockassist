import { base58, hex } from '@scure/base';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Calls } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { fromBase64, toBase64 } from '../../src/adapters/town/chain/bytes';
import { RIDES, dollarsAddress } from '../../src/adapters/town/chain/programs';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import type { World } from '../../src/adapters/town/world';
import { ANA, NEEDS, memoryStorage, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, dollarsData, readMessage, rideData, someone, type FakeTown } from './fakeTown';
import { TRIP, begun, book, openPhone, until } from './phone';

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

let town: FakeTown;
let storage: ReturnType<typeof memoryStorage>;
const open: TownServices[] = [];
const phone = () => ({ link: createLink('http://localhost:8230/town', town.fetch), storage });
async function start(mode: 'rider' | 'driver' = 'rider'): Promise<TownServices> {
  const s = await begun(phone(), mode);
  open.push(s);
  return s;
}
async function again(s: TownServices): Promise<TownServices> {
  await s.saved();
  s.stop();
  const next = await openPhone(phone());
  open.push(next);
  return next;
}
const saved = (): World => JSON.parse(storage.data.get(TOWN_KEY)!) as World;

beforeEach(() => { town = createFakeTown(); storage = memoryStorage(); });
afterEach(() => { for (const s of open.splice(0)) s.stop(); });

async function wholeRide(s: TownServices): Promise<string> {
  const { id } = await book(s);
  town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
  town.move(id, 'arrived', town.driver, { arrivedAt: 1_800_000_000 });
  await until(() => s.network.ride(id)!.state === 'in_trip'); // both phones compared the digits
  town.move(id, 'ended', town.driver, { endedAt: 1_800_000_001 });
  await until(() => s.network.ride(id)!.state === 'ended');
  await s.network.act(id, { type: 'all_good', by: 'rider' });
  return id;
}

describe('an honest town', () => {
  it('takes a ride from booking to payment', async () => {
    const s = await start();
    const id = await wholeRide(s);
    expect(s.network.ride(id)).toMatchObject({ state: 'settled', settlement: { how: 'all_good', driverCents: 950 } });
    expect([s.money.free(), s.money.held(), s.town.trouble()]).toEqual([9050, 0, null]);
  });

  it('gets only messages made here: the rides program alone, one call each, for the ride at hand', async () => {
    const s = await start();
    const id = await wholeRide(s);
    const messages = town.sent().map(({ message }) => readMessage(fromBase64(message)));
    expect(messages.map((m) => m.call)).toEqual(['book_ride', 'start_trip', 'confirm']);
    for (const m of messages) expect(m).toMatchObject({ payer: town.payer, signers: 2, programs: [RIDES], ride: id });
  });
});

describe('a town that lies', () => {
  const lieOnce = <C extends keyof Calls>(at: C, change: (truth: Calls[C]['answer'], ask: Calls[C]['ask']) => unknown) => {
    town.lie = (call, ask, truth) => ((call as string) === at ? change(truth as never, ask as never) : truth) as never;
  };

  it.each([
    ['another network', 'join', (t: object) => ({ ...t, genesis: someone('elsewhere') })],
    ['a public network', 'join', (t: object) => ({ ...t, genesis: '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d' })],
    ['another number with the old network', 'join', (t: object) => ({ ...t, number: 78 })],
    ['the rider as the one who pays the fees', 'join', (t: object, ask: { me: string }) => ({ ...t, payer: ask.me })],
    ['other programs', 'hello', (t: object) => ({ ...t, rides: someone('rides') })],
    ['the money account of somebody else', 'accounts', (t: Calls['accounts']['answer']) => ({
      ...t, accounts: t.accounts.map((a, i) => (i === 0 ? { owner: a!.owner, data: toBase64(dollarsData(town.mint, town.rider, 900_000)) } : a)),
    })],
    ['an account of another program', 'accounts', (t: Calls['accounts']['answer']) => ({ ...t, accounts: t.accounts.map((a) => a && { ...a, owner: RIDES }) })],
    ['no account at all', 'accounts', (t: object) => ({ ...t, accounts: [] })],
  ] as const)('is refused before anything is signed: %s', async (_name, call, change) => {
    lieOnce(call, change as never);
    const s = await openPhone(phone());
    open.push(s);
    await signIn(s, ANA).catch(() => {}); // other programs are noticed even earlier
    if (call !== 'hello') {
      await s.account.update({ firstName: 'Ana', onboarded: true });
      await until(() => s.town.trouble() === 'wrong');
      await expect(book(s)).rejects.toMatchObject({ code: expect.stringMatching(/not_genuine|no_answer/) });
    }
    expect(s.money.free()).toBe(0);
    expect(town.sent()).toEqual([]);
  });

  const other = (change: Partial<ChainRide>) => (r: ChainRide) => ({ owner: RIDES, data: toBase64(rideData({ ...r, ...change })) });
  it.each([
    ['another driver', other({ driver: someone('Somebody else') })],
    ['another fare', other({ fareCents: 1950 })],
    ['other terms', other({ termsHash: new Uint8Array(32) })],
    ['another rider', other({ rider: someone('Somebody else') })],
    ['other dollars', other({ mint: someone('other dollars') })],
    ['another program', (r: ChainRide) => ({ owner: someone('program'), data: toBase64(rideData(r)) })],
    ['half an account', (r: ChainRide) => ({ owner: RIDES, data: toBase64(rideData(r).slice(0, 200)) })],
    ['no account any more', () => null],
  ])('cannot change a ride that is booked: %s', async (_name, change) => {
    const s = await start();
    const { id } = await book(s);
    const before = s.network.ride(id);
    lieOnce('accounts', (t, { keys }) => ({ ...t, accounts: t.accounts.map((a, i) => (keys[i] === id ? change(town.rides.get(id)!) : a)) }));
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    await until(() => s.town.trouble() === 'wrong');
    expect(s.network.ride(id)).toEqual(before);
    const signed = town.sent().length;
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'not_genuine' });
    expect(town.sent()).toHaveLength(signed);
    town.lie = (_c, _a, truth) => truth; // it was a slip: the app goes on once everything proves right again
    await until(() => s.town.trouble() === null && s.network.ride(id)!.state === 'on_the_way');
  });

  it('cannot say that the fare is held when it is not', async () => {
    const s = await start();
    const { id } = await book(s);
    lieOnce('accounts', (t, { keys }) => ({ ...t, accounts: t.accounts.map((a, i) => (keys[i] === dollarsAddress(town.mint, id) ? null : a)) }));
    town.pass(1);
    await expect(s.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'not_genuine' });
  });

  it('cannot give a reason for a payment that does not fit the account', async () => {
    const s = await start();
    const { id } = await book(s);
    lieOnce('history', () => []);
    town.settle(id, 'cancelled', 'cancel', town.payer);
    await until(() => s.town.trouble() === 'wrong');
    expect(s.network.ride(id)!.settlement).toBeNull();
  });

  it('cannot slip bytes into a message in place of the block', async () => {
    const s = await start();
    lieOnce('blockhash', () => ({ blockhash: base58.encode(new Uint8Array(40).fill(7)) }));
    await expect(book(s)).rejects.toMatchObject({ code: 'not_genuine' });
    expect(town.sent()).toEqual([]);
    expect(s.network.activeRide('rider')).toBeNull();
    town.lie = (_c, _a, truth) => truth;
    await until(() => s.town.trouble() === null); // it has proved everything again
    expect((await book(s)).state).toBe('searching');
  });
});

describe('somebody asks for a drive', () => {
  const asked = async (change: Parameters<FakeTown['request']>[0], words: (told: ReturnType<FakeTown['request']>['told']) => object = () => ({})) => {
    const s = await start('driver');
    await s.driver.setOnline(true);
    const { ride, told } = town.request(change);
    town.say(ride, { what: 'request', request: { ...told, ...words(told) } });
    return { s, ride };
  };

  it('shows a request that is what it says, and signs exactly its fare and terms', async () => {
    const { s, ride } = await asked(() => ({}));
    const offer = await until(() => s.driver.currentOffer());
    expect(offer.ride).toMatchObject({ id: ride, quote: { totalCents: 950 }, rider: { firstName: 'Rosa' } });
    expect(await s.driver.acceptOffer(ride)).toMatchObject({ state: 'on_the_way' });
    const { message } = town.sent()[0]!;
    const { call, args } = readMessage(fromBase64(message));
    expect([call, args.u64(), toBase64(args.take(32))]).toEqual(['accept_ride', 9_500_000n, toBase64(town.rides.get(ride)!.termsHash)]);
  });

  it.each([
    ['booked for less than it says', () => ({ fareCents: 500 }), undefined],
    ['booked for another driver', () => ({ driver: someone('Somebody else') }), undefined],
    ['booked with other terms', () => ({ termsHash: new Uint8Array(32) }), undefined],
    ['shown with another way', () => ({}), (t: { route: object }) => ({ route: { ...t.route, meters: 1 } })],
    ['shown with another drop-off', () => ({}), (t: { terms: object }) => ({ terms: { ...t.terms, dropoff: TRIP.pickup } })],
    ['shown under the address of another ride', () => ({}), () => ({ ride: someone('ride') })],
  ])('never shows one that is %s', async (_name, change, words) => {
    const { s, ride } = await asked(change, words as never);
    await until(() => town.asked.some((a) => a.call === 'accounts' && (a.ask as { keys: string[] }).keys.length === 2));
    await wait(60);
    expect(s.driver.currentOffer()).toBeNull();
    await expect(s.driver.acceptOffer(ride)).rejects.toMatchObject({ code: 'offer_gone' });
    expect(town.sent()).toEqual([]);
  });
});

describe('answers that do not come', () => {
  it('books once, although the town was not heard to say yes', async () => {
    const s = await start();
    let lost = 0;
    town.lose = (call) => (call === 'send' && lost++ === 0 ? 'answer' : null);
    expect((await book(s)).state).toBe('searching');
    expect(town.rides.size).toBe(1);
    expect(s.money.free()).toBe(9050);
  });

  it('sends the same bytes again when they did not arrive', async () => {
    const s = await start();
    let lost = 0;
    town.lose = (call) => (call === 'send' && lost++ < 2 ? 'question' : null);
    await book(s);
    const sent = town.sent().map((m) => m.message);
    expect(sent.length).toBeGreaterThanOrEqual(3);
    expect(new Set(sent).size).toBe(1);
    expect(town.rides.size).toBe(1);
  });

  it('says that it does not know, books nothing else meanwhile, and finds out by itself', async () => {
    const s = await start();
    const { quote, pickupMinutes } = await s.network.quote(TRIP.pickup, TRIP.dropoff, NEEDS);
    const wanted = { ...TRIP, needs: NEEDS, quoteId: quote.id, pickupMinutes };
    let silent = false;
    town.lose = (call) => {
      if (call === 'send') silent = true;
      return silent ? (call === 'send' ? 'answer' : 'question') : null;
    };
    await expect(s.network.book(wanted)).rejects.toMatchObject({ code: 'not_known_yet' });
    await expect(s.network.book(wanted)).rejects.toMatchObject({ code: 'not_known_yet' });
    town.lose = () => null;
    const ride = await until(() => s.network.activeRide('rider'));
    expect(ride.state).toBe('searching');
    expect(town.rides.size).toBe(1);
  });

  it('says that nothing was sent when the town was silent before', async () => {
    const s = await start();
    const { quote, pickupMinutes } = await s.network.quote(TRIP.pickup, TRIP.dropoff, NEEDS);
    town.lose = () => 'question';
    await expect(s.network.book({ ...TRIP, needs: NEEDS, quoteId: quote.id, pickupMinutes })).rejects.toMatchObject({ code: 'no_answer' });
    await until(() => s.town.trouble() === 'gone');
    expect(town.sent()).toEqual([]);
    town.lose = () => null;
    await until(() => s.town.trouble() === null);
    expect((await book(s)).state).toBe('searching');
  });

  it('goes on after a reload with what was decided, with the very same signature', async () => {
    const s = await start();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    const booking = book(s).catch(() => {});
    await until(() => town.sent().length > 0);
    await s.saved();
    const [entry] = saved().entries;
    expect(entry!.intent).toMatchObject({ call: { call: 'book_ride' }, message: town.sent()[0]!.message });
    s.stop();
    town.lose = () => null;
    const next = await openPhone(phone());
    open.push(next);
    const ride = await until(() => next.network.activeRide('rider'));
    await booking;
    expect(ride).toMatchObject({ id: entry!.id, state: 'searching' });
    expect(new Set(town.sent().map((m) => m.signature)).size).toBe(1);
    expect(town.rides.size).toBe(1);
  });

  it('is saved before it is sent', async () => {
    const s = await start();
    let known: string | null | undefined;
    town.lose = (call) => {
      if (call === 'send') known = saved().entries[0]?.intent?.signature;
      return null;
    };
    await book(s);
    expect(known).toBe(town.sent()[0]!.signature);
  });

  it('signs again when the block was too old', async () => {
    const s = await start();
    let old = 0;
    const { fetch } = town;
    const stale: Fetch = async (url, init) => (init.body.startsWith('{"call":"send"') && old++ === 0 ? { json: async () => ({ ok: { sent: 'sign_again' } }) } : fetch(url, init));
    s.stop();
    const next = await openPhone({ link: createLink('http://localhost:8230/town', stale), storage });
    open.push(next);
    expect((await book(next)).state).toBe('searching'); // right after opening: it waits until the town has proved itself
    expect(old).toBe(2);
    expect(town.rides.size).toBe(1);
  });

  it('gives up waiting for an answer that never comes', async () => {
    const never: Fetch = (_url, { signal }) => new Promise((_done, failed) => { signal.addEventListener('abort', () => failed(new Error('aborted'))); });
    await expect(createLink('http://localhost:8230/town', never).ask('hello', {}, { patience: 20 })).rejects.toMatchObject({ code: 'silent' });
  });

  it('takes two taps as one', async () => {
    const s = await start();
    const { id } = await book(s);
    const both = await Promise.allSettled([1, 2].map(() => s.network.act(id, { type: 'cancel', by: 'rider' })));
    expect(both.map((b) => b.status)).toContain('fulfilled');
    expect(town.sent()).toHaveLength(2);
    expect(s.money.free()).toBe(10_000);
  });
});

describe('answers that come twice', () => {
  it('counts the same news once', async () => {
    const s = await start();
    const { id } = await book(s);
    town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });
    town.move(id, 'arrived', town.driver, { arrivedAt: 1_800_000_000 });
    town.lie = (call, _ask, truth) => {
      if (call !== 'news') return truth;
      const news = truth as Calls['news']['answer'];
      const twice = town.items.flatMap((i) => [i, i]).map((i) => (i.what === 'digits' ? { ...i, digits: '000' } : i));
      return { ...news, items: twice } as never; // all of them, always, and wrong digits
    };
    await until(() => s.network.ride(id)!.pinAttempts > 0);
    await wait(80);
    expect(s.network.ride(id)!.pinAttempts).toBe(1);
    expect(s.network.ride(id)!.state).toBe('arrived');
  });
});

describe('the keys and the storage', () => {
  it('never lets the secret key out of the wallet', async () => {
    const said: unknown[][] = [];
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation((...args) => { said.push(args); }));
    const s = await start();
    await wholeRide(s);
    await s.saved();
    const [keyName] = [...storage.data.keys()].filter((k) => k.includes('testkey'));
    const secret = hex.decode(storage.data.get(keyName!)!);
    expect(secret).toHaveLength(32);
    const elsewhere = JSON.stringify([town.asked, said, [...storage.data].filter(([k]) => k !== keyName), s.account.me(), s.money.lines(), s.network.myRides('rider')]);
    for (const form of [hex.encode(secret), base58.encode(secret), toBase64(secret), toBase64(secret).replace(/=+$/, ''), [...secret].join(',')]) expect(elsewhere).not.toContain(form);
    spies.forEach((spy) => spy.mockRestore());
  });

  it('keeps everything under names that practice mode neither reads nor erases', async () => {
    const s = await start();
    await book(s);
    await s.saved();
    for (const key of storage.data.keys()) expect(key.startsWith('blockassist-town.')).toBe(true);
  });

  it.each([['damaged', 'not a key'], ['missing', null]])('goes on as the same person with a new key when the old one is %s', async (_what, left) => {
    const s = await start();
    await book(s);
    await s.saved();
    const number = s.money.accountNumber();
    const [name] = [...storage.data.keys()].filter((k) => k.includes('testkey'));
    if (left === null) storage.data.delete(name!);
    else storage.data.set(name!, left);
    const next = await again(s);
    await until(() => next.money.newKey() && next.money.free() === 10_000);
    expect(next.money.accountNumber()).not.toBe(number);
    expect(next.network.myRides('rider')).toEqual([]);
    expect(next.account.me()!.firstName).toBe('Ana');
    await next.money.newKeyRead();
    expect(next.money.newKey()).toBe(false);
    expect((await book(next)).state).toBe('searching');
  });

  it('forgets the town, the rides and the key when starting over, and nothing of practice mode', async () => {
    storage.data.set(STORAGE_KEY, 'practice');
    const s = await start();
    const { accountNumber } = s.money;
    const number = accountNumber();
    await s.account.reset();
    await s.saved();
    expect(s.account.me()).toBeNull();
    expect([...storage.data.keys()].filter((k) => k.includes('testkey'))).toEqual([]);
    expect(storage.data.get(STORAGE_KEY)).toBe('practice');
    await signIn(s, ANA);
    expect(s.money.accountNumber()).not.toBe(number);
  });
});

describe('the town itself', () => {
  it('was started again: says so, keeps what is known, and joins the new one only when asked', async () => {
    const s = await start();
    const { id } = await book(s);
    town = createFakeTown(78);
    const next = await again(s);
    await until(() => next.town.trouble() === 'restarted');
    expect(next.network.ride(id)).toMatchObject({ state: 'searching' });
    await expect(next.network.act(id, { type: 'cancel', by: 'rider' })).rejects.toMatchObject({ code: 'town_restarted' });
    next.town.startAgain();
    await until(() => next.town.trouble() === null && next.money.free() === 10_000);
    expect(next.network.ride(id)).toBeNull();
    expect(next.account.me()!.firstName).toBe('Ana');
    expect((await book(next)).state).toBe('searching');
  });

  it('works in two tabs without booking or paying twice', async () => {
    const shared = sharedStorage();
    const link = createLink('http://localhost:8230/town', town.fetch);
    const one = await begun({ link, ...shared.tab() });
    open.push(one);
    await one.saved();
    const two = await openPhone({ link, ...shared.tab() });
    open.push(two);
    await until(() => two.money.free() > 0);
    const { id } = await book(one);
    await until(() => two.network.activeRide('rider')?.id === id);
    await expect(book(two)).rejects.toMatchObject({ code: 'already_active' });
    await two.network.act(id, { type: 'cancel', by: 'rider' });
    await until(() => one.network.ride(id)!.state === 'cancelled' && one.money.free() === 10_000);
    expect(one.money.lines()).toEqual(two.money.lines());
  });
});
