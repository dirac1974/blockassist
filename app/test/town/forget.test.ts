import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Needs } from '@blockassist/core';
import { areaOf } from '../../src/adapters/geo/areas';
import { addressBytes, u64 } from '../../src/adapters/town/chain/bytes';
import { toUnits } from '../../src/adapters/town/chain/rides';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { cleanTown } from '../../src/adapters/town';
import { forgetAway, forgetRiders } from '../../src/adapters/town/forget';
import { createLink } from '../../src/adapters/town/link';
import { putAway, type Entry, type World } from '../../src/adapters/town/world';
import type { TownServices } from '../../src/adapters/town';
import { backupKey } from '../../src/adapters/sim/storage';
import { memoryStorage } from '../sim/helpers';
import { createFakeTown, eventData, type FakeTown } from './fakeTown';
import { begun, openPhone, until, type Phone } from './phone';

// With the programs, the driver's phone holds the signed terms: the rider's name, both addresses, and the salt that makes
// a guess about them checkable against the chain. After the ride it holds none of that, and still knows a false account.

const MINUTE = 60_000;
const NEEDS_WALKER: Needs = { wheelchair: false, walker: true, doorHelp: true, serviceAnimal: false };

let town: FakeTown;
let storage: ReturnType<typeof memoryStorage>;
let ahead = 0;
const open: TownServices[] = [];
const keep = (s: TownServices): TownServices => { open.push(s); return s; };
const phone = (): Phone => ({ link: createLink('http://localhost:8230/town', town.fetch), storage, realNow: () => Date.now() + ahead });
const saved = (): World => JSON.parse(storage.data.get(TOWN_KEY)!) as World;
const seconds = () => 1_800_000_000 + Math.floor(Math.random() * 5);

beforeEach(() => { town = createFakeTown(); storage = memoryStorage(); ahead = 0; });
afterEach(() => { for (const s of open.splice(0)) s.stop(); });

type Asked = ReturnType<FakeTown['request']>['told'];
const secretsOf = ({ rider, terms, salt }: Asked): string[] =>
  [rider.firstName, terms.pickup.name, terms.pickup.detail, terms.dropoff.name, terms.dropoff.detail, ...[terms.pickup.at, terms.dropoff.at].flat().map(String), salt];

async function offered() {
  const s = keep(await begun(phone(), 'driver'));
  await s.account.update({ savedPlaces: [] }); // the driver's own home has the same address as this rider's
  await s.driver.setOnline(true);
  const { ride: id, told } = town.request(undefined, { needs: NEEDS_WALKER });
  town.say(id, { what: 'request', request: told });
  await until(() => s.driver.currentOffer());
  return { s, id, told };
}
async function driving(state: 'on_the_way' | 'in_trip') {
  const all = await offered();
  await all.s.driver.acceptOffer(all.id);
  if (state === 'on_the_way') return all;
  await all.s.network.act(all.id, { type: 'driver_arrives', by: 'driver' });
  town.move(all.id, 'in_trip', town.rider, { startedAt: seconds() });
  await until(() => all.s.network.ride(all.id)!.state === 'in_trip');
  return all;
}
const driven = (world = saved()): Entry[] => world.entries.filter((e) => e.side === 'driver');

async function nothingLeft(s: TownServices, id: string, told: Asked): Promise<void> {
  const shown = JSON.stringify([s.network.ride(id), s.network.myRides('driver'), s.driver.earnings(), s.driver.lastRide()]);
  await s.saved();
  for (const secret of secretsOf(told)) {
    expect(shown, 'a page can still show it').not.toContain(secret);
    expect(JSON.stringify([driven(), saved().request]), 'still saved').not.toContain(secret);
  }
  for (const { terms } of driven()) expect(terms.needs).toEqual({ wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false });
}

describe('what a driver’s phone forgets with the programs', () => {
  it('nothing while the ride is going on, and everything about the rider with the drop-off', async () => {
    const { s, id, told } = await driving('in_trip');
    await s.saved();
    for (const secret of secretsOf(told)) expect(JSON.stringify(driven())).toContain(secret);
    const ended = await s.network.act(id, { type: 'end', by: 'driver' });
    expect(ended).toMatchObject({ state: 'ended', rider: { firstName: '' }, route: { points: [] } });
    expect(ended.pickup.at).toEqual(areaOf(told.terms.pickup.at).middle);
    expect(ended.dropoff).toEqual(ended.pickup);
    await nothingLeft(s, id, told);
  });

  it('and when a ride is given up', async () => {
    const { s, id, told } = await driving('on_the_way');
    expect((await s.network.act(id, { type: 'cancel', by: 'driver' })).state).toBe('cancelled');
    await nothingLeft(s, id, told);
  });

  it('and with a safety report: at once at the pickup, but in the car only when it has stopped', async () => {
    const early = await driving('on_the_way');
    await early.s.network.act(early.id, { type: 'safety_report', by: 'driver' });
    await nothingLeft(early.s, early.id, early.told);
    early.s.stop();

    town = createFakeTown();
    storage = memoryStorage();
    const { s, id, told } = await driving('in_trip');
    expect((await s.network.act(id, { type: 'safety_report', by: 'driver' })).rider.firstName).toBe('Rosa');
    await s.network.act(id, { type: 'end', by: 'driver' });
    await nothingLeft(s, id, told);
  });

  it('and an offer that was declined, taken back, or never answered', async () => {
    const one = await offered();
    await one.s.driver.declineOffer(one.id);
    await nothingLeft(one.s, one.id, one.told);

    const two = town.request();
    town.say(two.ride, { what: 'request', request: two.told });
    await until(() => one.s.driver.currentOffer());
    town.say(two.ride, { what: 'request_gone' });
    await until(() => !one.s.driver.currentOffer());
    await nothingLeft(one.s, two.ride, two.told);

    const three = town.request();
    town.say(three.ride, { what: 'request', request: three.told });
    await until(() => one.s.driver.currentOffer());
    town.pass(5 * 60);
    await until(() => !one.s.driver.currentOffer());
    await until(() => !saved().request);
    await nothingLeft(one.s, three.ride, three.told);
  });

  it('and an offer whose town never answers again: five minutes by the clock on the wall are enough', async () => {
    const { s, id, told } = await offered();
    town.lose = () => 'question';
    town.pass(0);
    await until(() => s.town.trouble() === 'gone'); // from here on chain time stands still
    await s.saved();
    expect(saved().request).not.toBeNull();
    ahead = 5 * MINUTE + 1000;
    await until(() => !saved().request);
    await nothingLeft(s, id, told);
  });

  it('and a yes that was never sent, once the time for it is over', async () => {
    const { s, id, told } = await offered();
    town.lose = (call) => (call === 'blockhash' ? 'question' : null);
    await expect(s.driver.acceptOffer(id)).rejects.toMatchObject({ code: 'no_answer' });
    expect(driven()).toHaveLength(1);
    town.pass(6 * 60);
    await until(() => saved().entries[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('but not while nobody knows whether a yes has arrived, whatever time the town says it is', async () => {
    const { s, id, told } = await offered();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(s.driver.acceptOffer(id)).rejects.toMatchObject({ code: 'not_known_yet' });
    ahead = 4 * MINUTE; // too old to be sent again
    town.pass(6 * 60);
    await until(() => !saved().entries[0]!.intent);
    await s.saved();
    expect(JSON.stringify(driven())).toContain(told.salt);
    town.lose = () => null;
    town.move(id, 'on_the_way', told.terms.driver, { acceptedAt: seconds() }); // it had arrived after all
    await until(() => s.network.ride(id)?.state === 'on_the_way');
    expect(s.network.ride(id)).toMatchObject({ rider: { firstName: 'Rosa' }, pickup: { name: told.terms.pickup.name } });
    expect(s.town.trouble()).toBeNull();
  });

  it('nor while the yes is being signed', async () => {
    const { id } = await offered();
    const world = saved();
    const entry = { ...world.request!, intent: { call: { call: 'accept_ride' as const }, stateBefore: 'booked', message: null, signature: null, decidedAt: Date.now(), sentAt: Date.now() } };
    const asked = { ...world, request: null, entries: [entry] };
    forgetRiders(asked, { time: Infinity, wall: Date.now(), lost: false });
    expect([asked.entries[0]!.id, asked.entries[0]!.rider.firstName]).toEqual([id, 'Rosa']);
    forgetRiders({ ...asked, entries: [Object.assign(entry, { intent: null })] }, { time: Infinity, wall: Date.now(), lost: false });
    expect(entry.rider.firstName).toBe('');
  });

  it('and a yes that never arrived, when the chain says that the request is closed', async () => {
    const { s, id, told } = await offered();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(s.driver.acceptOffer(id)).rejects.toMatchObject({ code: 'not_known_yet' });
    ahead = 4 * MINUTE;
    town.settle(id, 'cancelled', 'cancel', town.rider);
    await until(() => saved().entries[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('a request that comes after the person has stopped is not even saved', async () => {
    const { s } = await offered();
    await s.driver.setOnline(false);
    const late = town.request();
    town.say(late.ride, { what: 'request', request: late.told });
    await until(() => saved().after >= town.items.at(-1)!.n);
    await nothingLeft(s, late.ride, late.told);
  });

  it('what was read out and the way of the car go too, and a trip on hold that has ended on the chain', async () => {
    const { s, id } = await driving('in_trip');
    town.say(id, { what: 'digits', digits: '4711' });
    town.say(id, { what: 'drives', to: 'dropoff', drive: { startAt: 1_800_000_000_000, driveMs: 60_000, holdShare: 0, holdMs: 0, stopShare: 1 } });
    await until(() => driven()[0]?.heard && driven()[0]?.drive);
    const full = structuredClone(saved());
    await s.network.act(id, { type: 'end', by: 'driver' });
    await s.saved();
    const [entry] = driven();
    expect([entry!.heard, entry!.drive, entry!.salt]).toEqual([null, null, '']);

    Object.assign(full.entries[0]!, { unsafeAt: 1, unsafeFrom: 'in_trip', endedHere: null });
    const when = { time: 0, wall: Date.now(), lost: false };
    forgetRiders(full, when);
    expect(full.entries[0]!.rider.firstName).toBe('Rosa'); // somebody is still in the car
    full.entries[0]!.account = entry!.account; // the rider has ended the trip
    forgetRiders(full, when);
    expect(full.entries[0]!.rider.firstName).toBe('');
  });
});

describe('without a town to ask, or signed out', () => {
  const HOUR = 60 * MINUTE;
  /** By ride-rules.json: two hours to the pickup, two hours there, and twelve in the car. */
  const LAST = { on_the_way: 16, in_trip: 12 } as const;
  const tellsOf = (told: Asked, where: unknown): string[] => secretsOf(told).filter((secret) => JSON.stringify(where).includes(secret));
  const partOf = () => saved().accounts[0]!.part!;

  it('a request goes with signing out, also one that an earlier version has left there', async () => {
    const { s, told } = await offered();
    await s.saved();
    const { request } = saved();
    expect(tellsOf(told, request)).not.toEqual([]);
    await s.signIn.signOut();
    await s.saved();
    expect(partOf().request).toBeNull();
    s.stop();
    const world = saved();
    const signedIn = Object.assign(structuredClone(world), { signedIn: world.accounts[0]!.id, request });
    putAway(signedIn);
    expect([signedIn.request, signedIn.accounts[0]!.part!.request]).toEqual([null, null]);
    world.accounts[0]!.part!.request = request;
    storage.data.set(TOWN_KEY, JSON.stringify(world));
    const again = keep(await openPhone(phone()));
    await again.saved();
    expect(partOf().request).toBeNull();
  });

  it('a ride keeps its pickup until its last possible moment, and then loses it', async () => {
    for (const state of ['on_the_way', 'in_trip'] as const) {
      const { s, id, told } = await driving(state);
      town.lose = () => 'question';
      await until(() => s.town.trouble() === 'gone');
      ahead = LAST[state] * HOUR - 5 * MINUTE;
      await s.account.update({ firstName: 'Ana' }); // any change
      await s.saved();
      expect(tellsOf(told, driven()), `${state}: too early`).toHaveLength(secretsOf(told).length);
      ahead += 6 * MINUTE;
      await until(() => driven()[0]!.forgotten);
      await nothingLeft(s, id, told);
      s.stop();
      town = createFakeTown();
      storage = memoryStorage();
      ahead = 0;
    }
  });

  it('and when the app is opened the next day, signed in with no town, or signed out', async () => {
    for (const out of [false, true]) {
      const { s, told } = await driving('on_the_way');
      if (out) await s.signIn.signOut();
      await s.saved();
      s.stop();
      const entries = () => (out ? partOf().entries : saved().entries);
      expect(tellsOf(told, entries())).not.toEqual([]);
      town.lose = () => 'question';
      ahead = 30 * HOUR;
      const again = keep(await openPhone(phone()));
      await until(() => entries()[0]!.forgotten);
      expect(tellsOf(told, entries())).toEqual([]);
      again.stop();
      town = createFakeTown();
      storage = memoryStorage();
      ahead = 0;
    }
  });

  it('and while the app stays open with nobody signed in', async () => {
    const { s, told } = await driving('on_the_way');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await s.signIn.signOut();
      ahead = 30 * HOUR;
      await vi.advanceTimersByTimeAsync(61_000);
      await s.saved();
      expect(tellsOf(told, [partOf().entries, partOf().request])).toEqual([]); // `desk.at` is the practice home, for everybody
    } finally {
      vi.useRealTimers();
    }
  });

  it('the town is asked first: a phone whose clock jumps ahead does not lose a ride that is under way', async () => {
    const { s, id, told } = await driving('on_the_way');
    ahead = 40 * HOUR;
    await s.account.update({ firstName: 'Ana' });
    expect(s.network.ride(id)!.rider.firstName).toBe('Rosa');
    await s.saved();
    s.stop();
    ahead = 90 * HOUR;
    const again = keep(await openPhone(phone()));
    await until(() => again.money.free() > 0 && town.asked.filter((a) => a.call === 'news').length > 5);
    expect(again.network.ride(id)).toMatchObject({ state: 'on_the_way', rider: { firstName: 'Rosa' } });
    town.lose = () => 'question'; // contact is lost only now, so the hours before do not count
    await until(() => again.town.trouble() === 'gone');
    await again.saved();
    expect(tellsOf(told, driven())).toHaveLength(secretsOf(told).length);
  });

  it('a clock that was set back starts the wait again, and does not stretch it by the difference', async () => {
    const { s, id, told } = await driving('in_trip');
    town.lose = () => 'question';
    await until(() => s.town.trouble() === 'gone');
    ahead = -30 * 24 * HOUR;
    await s.account.update({ firstName: 'Ana' });
    ahead += 11 * HOUR;
    await s.account.update({ firstName: 'Ana' });
    expect(s.network.ride(id)!.rider.firstName).toBe('Rosa');
    ahead += 2 * HOUR;
    await until(() => driven()[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('a clock that is wrong for a moment does not cost the pickup of a ride that is under way', async () => {
    const { s, id, told } = await driving('on_the_way');
    town.lose = () => 'question';
    await until(() => s.town.trouble() === 'gone');
    for (const back of [-48 * HOUR, 5 * MINUTE, -24 * HOUR, 10 * MINUTE]) {
      ahead = back;
      await s.account.update({ firstName: 'Ana' });
    }
    await s.saved();
    expect(s.network.ride(id)!.rider.firstName).toBe('Rosa');
    expect(tellsOf(told, driven())).toHaveLength(secretsOf(told).length);
    ahead = 17 * HOUR;
    await until(() => driven()[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('a request goes in time too, with no town and a clock that was set back', async () => {
    const { s, id, told } = await offered();
    town.lose = () => 'question';
    await until(() => s.town.trouble() === 'gone');
    ahead = -24 * HOUR;
    await s.account.update({ firstName: 'Ana' });
    ahead += 4 * MINUTE;
    await s.account.update({ firstName: 'Ana' });
    await s.saved();
    expect(saved().request).toBeNull();
    await nothingLeft(s, id, told);
  });

  it('and a yes that was never sent', async () => {
    const { s, id, told } = await offered();
    town.lose = (call) => (call === 'blockhash' ? 'question' : null);
    await expect(s.driver.acceptOffer(id)).rejects.toMatchObject({ code: 'no_answer' });
    town.lose = () => 'question';
    await until(() => s.town.trouble() === 'gone');
    expect(tellsOf(told, driven())).not.toEqual([]);
    ahead = 4 * MINUTE;
    await s.account.update({ firstName: 'Ana' });
    await until(() => driven()[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('the wait starts with the last thing the town confirmed, also when its news no longer comes', async () => {
    const { s, id, told } = await driving('on_the_way');
    town.lose = (call) => (call === 'news' ? 'question' : null);
    await until(() => s.town.trouble() === 'gone');
    ahead = HOUR;
    await s.network.act(id, { type: 'driver_arrives', by: 'driver' });
    town.lose = () => 'question';
    ahead = 14.5 * HOUR; // more than 14 hours after the last news, less than 14 hours after the arrival
    await s.account.update({ firstName: 'Ana' });
    await s.saved();
    expect(tellsOf(told, driven())).toHaveLength(secretsOf(told).length);
    ahead = 15.1 * HOUR;
    await until(() => driven()[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('and all of it while the app is in practice mode', async () => {
    for (const out of [false, true]) {
      const { s, told } = await driving('on_the_way');
      if (out) await s.signIn.signOut();
      await s.saved();
      s.stop();
      const entries = () => (out ? partOf().entries : saved().entries);
      await cleanTown(storage, Date.now() + 15 * HOUR);
      expect(tellsOf(told, entries()), 'still possible').not.toEqual([]);
      const { stamp, signedIn } = saved();
      await cleanTown(storage, Date.now() + 17 * HOUR);
      expect(tellsOf(told, entries())).toEqual([]);
      expect([saved().stamp, saved().signedIn]).toEqual([stamp, signedIn]);
      town = createFakeTown();
      storage = memoryStorage();
    }
  });

  it('a yes nobody ever confirmed goes after the same time', async () => {
    const { s, id, told } = await offered();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    await expect(s.driver.acceptOffer(id)).rejects.toMatchObject({ code: 'not_known_yet' });
    ahead = 16 * HOUR;
    await s.account.update({ firstName: 'Ana' });
    await s.saved();
    expect(tellsOf(told, driven())).not.toEqual([]);
    ahead = 17 * HOUR;
    await until(() => driven()[0]!.forgotten);
    await nothingLeft(s, id, told);
  });

  it('what the rider wrote goes when nothing can be decided any more, ten days after the drop-off', async () => {
    const { s, id } = await driving('in_trip');
    await s.network.act(id, { type: 'end', by: 'driver' });
    town.say(id, { what: 'problem', kind: 'wrong_place', askedCents: null, words: { en: 'I live at 12 Oak Street', es: 'Vivo en 12 Oak Street' } });
    await until(() => s.network.ride(id)!.problem);
    await s.signIn.signOut();
    await s.saved();
    s.stop();
    for (const [days, there] of [[9, true], [10.1, false]] as const) {
      ahead = days * 24 * HOUR;
      const again = keep(await openPhone(phone()));
      await again.saved();
      expect(JSON.stringify(partOf().entries).includes('12 Oak Street'), `${days} days`).toBe(there);
      again.stop();
    }
  });

  it('a ride that turns out to go on after all can be given up without its pickup', async () => {
    const { s, id } = await driving('on_the_way');
    town.lose = () => 'question';
    await until(() => s.town.trouble() === 'gone');
    ahead = 17 * HOUR;
    await until(() => driven()[0]!.forgotten);
    town.lose = () => null;
    await until(() => s.town.trouble() === null);
    expect(s.network.activeRide('driver')).toMatchObject({ id, state: 'on_the_way', rider: { id: '', firstName: '' } });
    expect((await s.network.act(id, { type: 'cancel', by: 'driver' })).state).toBe('cancelled');
  });
});

describe('after it has forgotten', () => {
  const ended = async () => {
    const all = await driving('in_trip');
    await all.s.network.act(all.id, { type: 'end', by: 'driver' });
    return all;
  };

  it('the ride goes on: a problem, its words, an answer, and the money', async () => {
    const { s, id } = await ended();
    const fare = s.network.ride(id)!.quote.totalCents;
    town.say(id, { what: 'problem', kind: 'wrong_place', askedCents: 300, words: { en: 'I live at 12 Oak Street', es: 'Vivo en 12 Oak Street' } });
    town.move(id, 'agreeing', town.rider, { disputedAt: seconds() }, eventData('DisputeOpened', id, addressBytes(town.rider), u64(toUnits(300))));
    await until(() => s.network.ride(id)!.state === 'agreeing');
    expect(s.network.ride(id)!.problem).toMatchObject({ askedCents: 300, reportedBy: 'rider', statement: { rider: 'I live at 12 Oak Street' } });
    town.settle(id, 'settled', 'concession', town.rider); // the rider drops it
    await until(() => s.network.ride(id)!.state === 'settled');
    expect(s.town.trouble()).toBeNull();
    expect(s.network.ride(id)!.settlement).toMatchObject({ how: 'conceded', driverCents: fare });
    expect(s.network.ride(id)!.problem!.statement.rider).toBe('');
    await s.saved();
    expect(JSON.stringify(driven())).not.toContain('Oak Street');
  });

  it('it still knows an account with other terms, another fare or other people', async () => {
    for (const change of [{ termsHash: new Uint8Array(32).fill(7) }, { fareCents: 951 }]) {
      const { s, id } = await ended();
      Object.assign(town.rides.get(id)!, change);
      town.move(id, 'ended', town.rider);
      await until(() => s.town.trouble() === 'wrong');
      expect(s.network.ride(id)!.state).toBe('ended');
      s.stop();
      town = createFakeTown();
      storage = memoryStorage();
    }
  });

  it('and all of it holds after closing and opening the app', async () => {
    const { s, id, told } = await ended();
    await s.saved();
    s.stop();
    const again = keep(await openPhone(phone()));
    await nothingLeft(again, id, told);
    town.settle(id, 'settled', 'rider', town.rider);
    await until(() => again.network.ride(id)!.state === 'settled');
    expect(again.town.trouble()).toBeNull();
    await nothingLeft(again, id, told);
  });
});

describe('what an earlier version has saved', () => {
  /** The same phone with everything in it again, as it was before phones forgot. */
  async function asBefore() {
    const { s, id, told } = await driving('in_trip');
    await s.saved();
    const full = driven()[0]!;
    await s.network.act(id, { type: 'end', by: 'driver' });
    await s.saved();
    s.stop();
    const world = saved();
    const { account, announced, heldCents } = driven(world)[0]!;
    world.entries = [{ ...full, account, announced, heldCents }];
    return { world, id, told };
  }

  it('is erased when the app opens, although no town answers', async () => {
    const { world, id, told } = await asBefore();
    storage.data.set(TOWN_KEY, JSON.stringify(world));
    expect(storage.data.get(TOWN_KEY)).toContain('Rosa');
    town.lose = () => 'question';
    const s = keep(await openPhone(phone()));
    await nothingLeft(s, id, told);
  });

  it('is erased for somebody who is signed out', async () => {
    const { world, told } = await asBefore();
    const { version, stamp, accounts, signedIn, code, waits, last, ...part } = world;
    storage.data.set(TOWN_KEY, JSON.stringify({ ...world, entries: [], me: null, town: null, added: [], signedIn: null, accounts: accounts.map((a) => ({ ...a, part })) }));
    const s = keep(await openPhone(phone()));
    await s.saved();
    const left = JSON.stringify(saved().accounts[0]!.part!.entries);
    expect(saved().accounts[0]!.part!.entries).toHaveLength(1);
    for (const secret of secretsOf(told)) expect(left).not.toContain(secret);
  });

  it('is not kept in a copy of damaged data', async () => {
    const { world, id, told } = await asBefore();
    storage.data.set(TOWN_KEY, JSON.stringify({ ...world, after: 'broken' }));
    const s = keep(await openPhone(phone()));
    await s.saved();
    const copy = storage.data.get(backupKey(TOWN_KEY))!;
    expect(copy).toContain(id);
    for (const secret of secretsOf(told)) expect(copy).not.toContain(secret);
  });

  it('nor in a copy that an earlier version made', async () => {
    const { world, told } = await asBefore();
    storage.data.set(TOWN_KEY, JSON.stringify(world));
    storage.data.set(backupKey(TOWN_KEY), JSON.stringify([JSON.stringify(world)]));
    const s = keep(await openPhone(phone()));
    await s.saved();
    const copy = storage.data.get(backupKey(TOWN_KEY))!;
    expect(copy.length).toBeGreaterThan(50);
    for (const secret of secretsOf(told)) expect(copy).not.toContain(secret);
  });

  it('distances stay exact until the ride is closed, then to a tenth of a mile', async () => {
    const { world } = await asBefore();
    const [entry] = world.entries;
    forgetRiders(world, { time: 0, wall: 0, lost: false });
    expect([entry!.terms.meters, entry!.route.meters, entry!.quote.meters]).toEqual([4747, 4747, 4747]);
    Object.assign(entry!, { unsafeAt: 1, unsafeFrom: 'ended' });
    forgetRiders(world, { time: 0, wall: 0, lost: false });
    expect([entry!.terms.meters, entry!.route.meters, entry!.quote.meters]).toEqual([4667, 4667, 4667]);
  });

  it('the rider’s phone loses nothing', async () => {
    const { world } = await asBefore();
    const mine = { ...world.entries[0]!, side: 'rider' as const };
    world.entries = [structuredClone(mine)];
    forgetRiders(world, { time: Infinity, wall: 0, lost: false });
    forgetAway(world, 1e15);
    expect(world.entries).toEqual([mine]);
  });
});

