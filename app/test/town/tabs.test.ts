import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TownServices } from '../../src/adapters/town';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink } from '../../src/adapters/town/link';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { fromBase64, toBase64 } from '../../src/adapters/town/chain/bytes';
import { dollarsAddress } from '../../src/adapters/town/chain/programs';
import type { Case, World } from '../../src/adapters/town/world';
import { NEEDS, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, dollarsData, readMessage, rideData, type FakeTown } from './fakeTown';
import { TRIP, begun, book, openPhone, until } from './phone';

// Two tabs that save at the same moment: the one that has saved more often wins. Whatever the other one alone knows must
// still be there afterwards, because the money for it has already left.

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
const open: TownServices[] = [];
afterEach(() => { for (const s of open.splice(0)) s.stop(); });

let town: FakeTown;
let shared: ReturnType<typeof sharedStorage>;
beforeEach(() => { town = createFakeTown(); shared = sharedStorage(); });

async function twoTabs() {
  const link = () => createLink('http://localhost:8230/town', town.fetch);
  const a = await begun({ link: link(), ...shared.tab() });
  open.push(a);
  const b = await openPhone({ link: link(), ...shared.tab() });
  open.push(b);
  await until(() => b.account.me()?.onboarded && b.money.free() > 0);
  await wait(30);
  return { a, b };
}
const saved = (): World => JSON.parse(shared.memory.data.get(TOWN_KEY)!) as World;
const busy = (s: TownServices, times: number): void => { for (let n = 0; n < times; n += 1) void s.account.update({ firstName: `Ana${n}` }); };
/** Calls back once, in the same moment in which this tab changes to it. */
function when(s: TownServices, so: () => boolean, then: () => void): void {
  const off = s.network.subscribe(() => { if (so()) { off(); then(); } });
}
/** Nobody saves or asks any more, but for the news. What was just done may take a moment to end, more so on a busy computer. */
async function quiet(): Promise<void> {
  const now = () => [saved().stamp.revision, town.asked.filter((x) => x.call === 'join' || x.call === 'hello').length];
  let [saves, calls] = [Infinity, Infinity];
  for (let n = 0; n < 6 && (saves > 2 || calls > 0); n += 1) {
    const before = now();
    await wait(500);
    [saves, calls] = now().map((x, i) => x - before[i]!) as [number, number];
  }
  expect(saves, 'the two tabs go on saving').toBeLessThanOrEqual(2); // the clock of the town alone saves nothing
  expect(calls, 'the app goes on asking who the town is').toBe(0);
}

/** A tab that is closed as soon as it has saved this. */
const saveElsewhere = (world: World, revision: number) => shared.tab().storage.setItem(TOWN_KEY, JSON.stringify({ ...world, stamp: { ...world.stamp, revision, by: 'elsewhere' } }));

describe('what another tab has saved before it was closed', () => {
  async function oneTab() {
    const s = await begun({ link: createLink('http://localhost:8230/town', town.fetch), ...shared.tab() });
    open.push(s);
    await wait(30);
    return s;
  }

  it('does not take a booking out of the saved data, also if it is from a version that knew less', async () => {
    const s = await oneTab();
    const { givenUp: _unknown, chosen: _neither, ...before } = saved();
    const { id } = await book(s);
    await wait(100);
    town.lose = () => 'question'; // nothing the town says makes this tab save again
    await wait(600);
    await saveElsewhere(before as World, saved().stamp.revision + 100);
    await wait(50);
    expect(saved().entries.map((e) => e.id)).toEqual([id]);
    expect(s.network.activeRide('rider')?.id).toBe(id);
  });

  it('is saved again if the town has something new to say about itself, and only then', async () => {
    const s = await oneTab();
    const joins = () => town.asked.filter((x) => x.call === 'join').length;
    let judges = false;
    town.lie = (call, _ask, answer) => (call === 'news' ? { ...answer, items: null } : call === 'join' ? { ...answer, neighborsCanDecide: judges } : answer) as never; // it cannot be believed, so it is joined again and again
    await until(() => s.town.trouble() === 'wrong' && joins() > 3);
    const [{ revision }, before] = [saved().stamp, joins()];
    await until(() => joins() > before + 3);
    expect(saved().stamp.revision).toBe(revision);
    judges = true;
    await until(() => s.network.neighborsCanDecide());
    await wait(30);
    expect(saved().town!.neighborsCanDecide).toBe(true);
  });

  it('does not take a ride back to an earlier state for longer than a look at the town', async () => {
    const s = await oneTab();
    const { id } = await book(s);
    await wait(50);
    const before = saved();
    town.settle(id, 'cancelled', 'cancel', town.rides.get(id)!.rider);
    await until(() => s.network.ride(id)!.state === 'cancelled');
    await wait(30);
    await saveElsewhere({ ...before, after: saved().after }, saved().stamp.revision + 100);
    await wait(150); // the next news would come later
    expect([s.network.ride(id)!.state, s.money.free(), saved().entries[0]!.heldCents]).toEqual(['cancelled', 10_000, 0]);
  });

  it('makes this one look again if the other one knew more, although this one has saved more often', async () => {
    const s = await oneTab();
    const { id } = await book(s);
    await wait(50);
    const before = saved();
    town.lose = (call) => (call === 'news' ? 'question' : null); // so it can only know from the other tab
    await wait(600); // the question that is still open is answered first
    town.settle(id, 'cancelled', 'cancel', town.rides.get(id)!.rider);
    await wait(50);
    expect(s.network.ride(id)!.state).toBe('searching');
    const [entry] = before.entries;
    const chain = town.rides.get(id)!;
    const settled = { how: 'cancel', by: 'rider', riderCents: 950, driverCents: 0, at: chain.settledAt! * 1000 } as const;
    await saveElsewhere({ ...before, freeCents: 10_000, entries: [{ ...entry!, account: toBase64(rideData(chain)), heldCents: 0, announced: { ...entry!.announced, settled } }] }, 1);
    await until(() => s.network.ride(id)!.state === 'cancelled', 1000);
    expect(s.money.free()).toBe(10_000);
  });

  it('makes this one read the neighbors of a ride again if the other one has seen more of them', async () => {
    const s = await oneTab();
    await book(s);
    await wait(50);
    const looks = () => town.asked.filter((x) => x.call === 'accounts').length;
    const [before, world] = [looks(), saved()];
    await saveElsewhere(world, 1); // it knows nothing else
    await wait(30);
    expect(looks()).toBe(before);
    await saveElsewhere({ ...world, entries: [{ ...world.entries[0]!, panels: ['more'] }] }, 1);
    await until(() => looks() > before, 300);
  });
});

describe('old cases of others', () => {
  it('that one tab has taken out because there are many do not come back from a tab that has slept', async () => {
    const phone = () => ({ link: createLink('http://localhost:8230/town', town.fetch), ...shared.tab() });
    const first = await begun(phone());
    await wait(30);
    first.stop();
    const settled = town.rides.get(town.book(town.rider, { rideId: new Uint8Array(32).fill(1), driver: town.driver, fareCents: 950, termsHash: new Uint8Array(32) }))!;
    Object.assign(settled, { state: 'settled', acceptedAt: settled.bookedAt, arrivedAt: settled.bookedAt, startedAt: settled.bookedAt, endedAt: settled.bookedAt, settledAt: settled.bookedAt });
    const over = { disputed: null, offers: [], settled: { how: 'rider' as const, by: 'rider' as const, riderCents: 0, driverCents: 950, at: 1 } };
    const cases = Array.from({ length: 12 }, (_, n): Case => ({ id: `case ${n}`, round: 0, file: null, account: toBase64(rideData(settled)), announced: over, ballot: { vote: 1, salt: '' }, left: false, closed: true, panels: [], numbers: {}, noDraw: null }));
    await shared.tab().storage.setItem(TOWN_KEY, JSON.stringify({ ...saved(), cases, creditCents: 1200 }));
    const s = await openPhone(phone());
    open.push(s);
    await until(() => saved().cases.length === 10);
    await saveElsewhere({ ...saved(), givenUp: [], cases: cases.map(({ closed: _over, ...open }) => open), creditCents: 1200 }, 1);
    await wait(100);
    expect([saved().cases.map((c) => c.id), saved().creditCents, s.review.credits()]).toEqual([cases.slice(2).map((c) => c.id), 1200, 1200]);
  });
});

describe('a town that tells two tabs different things', () => {
  /** What one tab is told of its ride and its money. */
  const told = (change: (ride: ChainRide) => Partial<ChainRide>, cents: number, on: () => boolean): FakeTown['fetch'] => async (url, init) => {
    const reply = await town.fetch(url, init);
    const { call, ask } = JSON.parse(init.body) as { call: string; ask: { keys: string[] } };
    if (call !== 'accounts' || !on()) return reply;
    const body = await reply.json() as { ok: { accounts: ({ owner: string; data: string } | null)[] } };
    ask.keys.forEach((key, i) => {
      const say = (data: Uint8Array) => { body.ok.accounts[i] = { ...body.ok.accounts[i]!, data: toBase64(data) }; };
      const ride = town.rides.get(key);
      if (ride) say(rideData({ ...ride, ...change(ride) }));
      for (const { rider } of town.rides.values()) if (key === dollarsAddress(town.mint, rider)) say(dollarsData(town.mint, rider, 9050 + cents));
    });
    return { json: async () => body };
  };
  const way = (later: number) => ({ bookedAt }: ChainRide): Partial<ChainRide> => ({ state: 'on_the_way', acceptedAt: bookedAt + later });
  const trip = ({ bookedAt }: ChainRide): Partial<ChainRide> => ({ state: 'in_trip', acceptedAt: bookedAt + 1, arrivedAt: bookedAt + 2, startedAt: bookedAt + 3 });

  it.each([['of when the driver said yes', way(1), way(2), 0], ['of how far the ride is', trip, way(2), 0], ['of the money', way(1), way(1), 500]] as const)('comes to rest, and one of them says so: %s', async (_name, one, other, cents) => {
    let on = false;
    const phone = (fetch: FakeTown['fetch']) => ({ link: createLink('http://localhost:8230/town', fetch), ...shared.tab() });
    const a = await begun(phone(told(one, 0, () => on)));
    open.push(a);
    const b = await openPhone(phone(told(other, cents, () => on)));
    open.push(b);
    await until(() => b.money.free() > 0);
    const { id } = await book(a);
    await until(() => b.network.ride(id) && b.money.free() === 9050);
    await wait(50);
    on = true;
    town.move(id, 'on_the_way', town.driver, { acceptedAt: town.rides.get(id)!.bookedAt + 1 });
    await until(() => a.town.trouble() === 'wrong' || b.town.trouble() === 'wrong');
    await wait(1000);
    const before = saved().stamp.revision;
    await wait(1000);
    expect(saved().stamp.revision).toBe(before);
    expect([a, b].map((s) => s.town.trouble())).toContain('wrong');
    expect(a.network.ride(id)!.state).toBe(b.network.ride(id)!.state);
  });
});

describe('two tabs that both hear that the town was started again', () => {
  it.each([true, false])('ask again the next time if it was the same town after all, and lose no ride; the tab with the tap closes: %s', async (closes) => {
    let lost = false;
    const link = () => createLink('http://localhost:8230/town', async (url, options) => (lost && JSON.parse(options.body).call !== 'hello'
      ? { json: async () => ({ error: { code: 'no_town' } }) } : town.fetch(url, options)) as never);
    const a = await begun({ link: link(), ...shared.tab() });
    const b = await openPhone({ link: link(), ...shared.tab() });
    open.push(a, b);
    await until(() => b.money.free() > 0);
    const { id } = await book(a);
    await until(() => b.network.activeRide('rider'));
    lost = true;
    town.pass(1);
    await until(() => [a, b].every((s) => s.town.trouble() === 'restarted'));
    a.town.startAgain();
    await until(() => b.town.startingAgain());
    if (closes) a.stop();
    const rest = closes ? [b] : [a, b];
    lost = false;
    await until(() => rest.every((s) => s.town.trouble() === null));
    await until(() => !saved().leaving, 1000);
    expect(rest.map((s) => s.town.startingAgain())).toEqual(rest.map(() => false));
    await quiet();
    town = createFakeTown(78);
    await until(() => rest.every((s) => s.town.trouble() === 'restarted'));
    await wait(200);
    for (const s of rest) expect(s.network.myRides('rider').map((r) => r.id)).toEqual([id]);
    expect(saved().entries.map((e) => e.id)).toEqual([id]);
  });
});

it('a town that only one of two tabs took for a new one does not take the rides away later, without asking', async () => {
  let lost = false;
  let heard: () => void = () => {};
  let first = Promise.resolve();
  const a = await begun({ link: createLink('http://localhost:8230/town', async (url, options) => (lost && JSON.parse(options.body).call !== 'hello'
    ? { json: async () => ({ error: { code: 'no_town' } }) } : town.fetch(url, options)) as never), ...shared.tab() });
  const b = await openPhone({ link: createLink('http://localhost:8230/town', async (url, options) => { await first; return town.fetch(url, options) as never; }), ...shared.tab() });
  open.push(a, b);
  await until(() => b.money.free() > 0);
  const { id } = await book(a);
  await until(() => b.network.activeRide('rider'));
  lost = true;
  town.pass(1);
  await until(() => a.town.trouble() === 'restarted');
  first = new Promise((done) => { heard = done; }); // the other tab finds out only when this one is closed
  a.town.startAgain();
  await until(() => b.town.startingAgain());
  a.stop();
  heard();
  await until(() => !b.town.startingAgain() && !saved().leaving, 2000);
  await quiet();
  town = createFakeTown(78);
  await until(() => b.town.trouble() === 'restarted');
  await wait(200);
  expect(b.network.myRides('rider').map((r) => r.id)).toEqual([id]);
});

describe('an offer that is over', () => {
  const offer = () => { const { ride, told } = town.request(); return { ride, say: () => town.say(ride, { what: 'request', request: told }) }; };
  async function online(fetch: FakeTown['fetch'] = town.fetch): Promise<TownServices> {
    const s = await begun({ link: createLink('http://localhost:8230/town', fetch), ...shared.tab() }, 'driver');
    open.push(s);
    await s.driver.setOnline(true);
    return s;
  }

  it('does not return with the news, if the other tab has answered it and this one has not heard of it yet', async () => {
    const s = await online();
    await wait(30);
    const before = saved();
    const one = offer();
    await saveElsewhere({ ...before, givenUp: [one.ride] }, before.stamp.revision + 100);
    await wait(30);
    one.say();
    await until(() => saved().after >= town.items.at(-1)!.n);
    await wait(30);
    expect([s.driver.currentOffer(), saved().request]).toEqual([null, null]);
    const two = offer();
    two.say();
    expect((await until(() => s.driver.currentOffer())).ride.id).toBe(two.ride);
  });

  it.each([['was declined', true], ['had to make room', false]] as const)('does not take the place of the next one in a tab that was slow to look at it: it %s in the other tab', async (_name, declined) => {
    let held: string | null = null;
    let looking = false;
    let free = (): void => {};
    const gate = new Promise<void>((done) => { free = done; });
    const slow: FakeTown['fetch'] = async (url, options) => {
      const { call, ask } = JSON.parse(options.body) as { call: string; ask: { keys?: string[] } };
      const answer = await town.fetch(url, options);
      if (held !== null && call === 'accounts' && ask.keys?.[0] === held) {
        looking = true;
        await gate;
      }
      return answer;
    };
    const a = await online();
    const b = await openPhone({ link: createLink('http://localhost:8230/town', slow), ...shared.tab() });
    open.push(b);
    await until(() => b.driver.online() && b.money.free() > 0);
    await wait(50);
    const one = offer();
    held = one.ride;
    one.say();
    await until(() => looking && a.driver.currentOffer()?.ride.id === one.ride);
    if (declined) await a.driver.declineOffer(one.ride);
    const two = offer();
    two.say();
    await until(() => [a, b].every((s) => s.driver.currentOffer()?.ride.id === two.ride));
    a.stop(); // nobody else can bring it back
    let gone = false;
    b.network.subscribe(() => { gone ||= b.driver.currentOffer()?.ride.id !== two.ride; });
    free();
    await wait(300);
    expect(gone).toBe(false);
    expect(b.driver.currentOffer()?.ride.id).toBe(two.ride);
    expect(saved().request?.id).toBe(two.ride);
  });

  it('is remembered as over also if its time just runs out', async () => {
    const s = await online();
    const one = offer();
    one.say();
    await until(() => s.driver.currentOffer());
    town.pass(3600);
    await until(() => saved().request === null);
    expect(saved().givenUp).toEqual([one.ride]);
  });

  it('is not even saved if the person has stopped while it was looked at', async () => {
    let [id, stopped] = ['', false];
    const s = await online(async (url, init) => {
      const answer = await town.fetch(url, init);
      if (id && !stopped && init.body.includes(id)) { // the look at this offer
        stopped = true;
        await s.driver.setOnline(false);
      }
      return answer;
    });
    const one = offer();
    id = one.ride;
    one.say();
    await until(() => stopped);
    await wait(50);
    expect([s.driver.currentOffer(), saved().request]).toEqual([null, null]);
  });
});

describe('two tabs with the town that save at the same moment', { timeout: 60_000 }, () => {
  it.each([0, 1, 6, 8, 30].flatMap((times) => [[times, true], [times, false]] as const))('lose no booking: the other tab saves %i times, and this one closes: %s', async (times, closes) => {
    const { a, b } = await twoTabs();
    when(b, () => b.network.myRides('rider').length > 0 || saved().entries.length > 0, () => {
      busy(a, times);
      if (closes) setTimeout(() => b.stop(), 0);
    });
    void book(b).catch(() => {});
    await until(() => town.rides.size === 1 && a.money.free() === 9050, 5000).catch(() => {});
    await wait(150);
    const [id] = [...town.rides.keys()];
    if (id === undefined) { // it closed before anything was sent: then nothing was booked, and no money is gone
      expect([a.network.myRides('rider'), a.money.free()]).toEqual([[], 10_000]);
    } else {
      expect(a.network.activeRide('rider')?.id).toBe(id);
      expect([a.money.free(), a.money.held(), a.town.trouble()]).toEqual([9050, 950, null]);
      expect(saved().entries.map((e) => e.id)).toEqual([id]);
      expect(a.network.riderPin(id) ?? saved().entries[0]!.number).toMatch(/^\d{4}$/); // without it nobody can get in
    }
    expect(town.rides.size).toBeLessThanOrEqual(1);
    await quiet();
  });

  it('keep a booking also when the other one signs out', async () => {
    const { a, b } = await twoTabs();
    const booked = book(b).catch(() => {});
    await until(() => saved().entries[0]?.sent);
    busy(a, 8);
    await a.signIn.signOut();
    await booked;
    await wait(100);
    await signIn(a);
    await until(() => town.rides.size === 1 && a.money.free() === 9050);
    expect(a.network.activeRide('rider')?.id).toBe([...town.rides.keys()][0]);
    await wait(250); // both have just joined the town again
    await quiet();
  });

  it('do not bring back a booking that failed, and send nothing for it later', async () => {
    for (const times of [0, 1, 8]) {
      town = createFakeTown();
      shared = sharedStorage();
      const { a, b } = await twoTabs();
      town.lose = (call) => (call === 'blockhash' ? 'question' : null);
      when(a, () => saved().entries.length > 0, () => busy(b, times));
      const failed = book(a).then(() => null, (error: { code: string }) => error.code);
      expect(await failed).toMatch(/no_answer|not_found/);
      busy(b, times);
      await wait(200);
      town.lose = () => null;
      await wait(300);
      expect([a, b].map((s) => s.network.myRides('rider'))).toEqual([[], []]);
      expect([saved().entries, town.sent()]).toEqual([[], []]);
      await quiet();
      a.stop();
      b.stop();
    }
  });

  it.each([['at once', false], ['when the town answers again', true]] as const)('do not go back to an earlier state of a ride, and read it again %s', async (_name, silent) => {
    for (const times of [0, 1, 3, 10]) for (const saves of ['b', 'a'] as const) {
      const { a, b } = await twoTabs();
      const { id } = await book(a);
      await until(() => b.network.ride(id) && b.money.free() === 9050);
      const [hears, other] = saves === 'b' ? [a, b] : [b, a];
      when(hears, () => hears.network.ride(id)!.state === 'cancelled', () => {
        busy(other, times);
        if (silent) town.lose = (call) => (call === 'accounts' ? 'question' : null);
        setTimeout(() => { town.lose = () => null; }, 80);
      });
      town.settle(id, 'cancelled', 'cancel', town.rides.get(id)!.rider);
      await until(() => hears.network.ride(id)!.state === 'cancelled' || other.network.ride(id)!.state === 'cancelled');
      await wait(700);
      expect([a, b].map((s) => [s.network.ride(id)!.state, s.money.free(), s.money.held()]), `${times} times`).toEqual([['cancelled', 10_000, 0], ['cancelled', 10_000, 0]]);
      expect(saved().entries[0]!.heldCents).toBe(0);
      const looks = () => town.asked.filter((x) => x.call === 'accounts').length;
      if (silent && times === 10) {
        const before = looks();
        await wait(1200);
        expect(looks(), 'it goes on reading what it knows').toBe(before);
      }
      a.stop();
      b.stop();
      town = createFakeTown();
      shared = sharedStorage();
    }
  });

  it('agree also if the other one saved while this one was opening and could not hear it yet', async () => {
    const link = () => createLink('http://localhost:8230/town', town.fetch);
    const a = await begun({ link: link(), ...shared.tab() });
    open.push(a);
    await wait(30);
    const { storage, watch } = shared.tab();
    let read = false;
    const b = await openPhone({ link: link(), watch, storage: { ...storage, getItem: async (key) => {
      const text = await storage.getItem(key);
      if (key === TOWN_KEY && !read) {
        read = true;
        await a.account.update({ firstName: 'Bea' });
        await wait(20);
      }
      return text;
    } } });
    open.push(b);
    expect(read).toBe(true);
    await until(() => b.account.me()?.firstName === 'Bea', 1000);
    expect(a.account.me()?.firstName).toBe('Bea');
  });

  it('keep what the person has chosen for the next ride, and that it is over after one', async () => {
    const { a, b } = await twoTabs();
    const next = () => [a, b].map((s) => s.practice!.nextTrip());
    a.practice!.setNextTrip('short');
    busy(b, 3); // it knows nothing of that yet
    await wait(50);
    expect(next()).toEqual(['short', 'short']);
    when(a, () => a.practice!.nextTrip() === 'smooth', () => busy(b, 10));
    const { id } = await book(a);
    await wait(50);
    expect(next()).toEqual(['smooth', 'smooth']);
    await a.network.act(id, { type: 'cancel', by: 'rider' });
    a.practice!.setNextTrip('late');
    await a.driver.setOnline(true);
    await until(() => next().join() === 'late,late' && b.driver.online());
    const { ride, told } = town.request();
    town.say(ride, { what: 'request', request: told });
    await until(() => a.driver.currentOffer());
    when(a, () => a.practice!.nextTrip() === 'smooth', () => busy(b, 10));
    await a.driver.acceptOffer(ride);
    await wait(50);
    expect(next()).toEqual(['smooth', 'smooth']);
  });

  it('keep what a problem is about, from the moment it is sent', async () => {
    const { a, b } = await twoTabs();
    const { id } = await book(a);
    const { bookedAt } = town.rides.get(id)!;
    town.move(id, 'ended', town.driver, { acceptedAt: bookedAt, arrivedAt: bookedAt, startedAt: bookedAt, endedAt: bookedAt });
    await until(() => [a, b].every((s) => s.network.ride(id)?.state === 'ended'));
    const off = a.network.subscribe(() => busy(b, 1));
    await a.network.act(id, { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: 'He shouted' });
    off();
    await until(() => [a, b].every((s) => s.network.ride(id)?.state === 'agreeing'));
    await wait(50);
    for (const s of [a, b]) expect(s.network.ride(id)!.problem).toMatchObject({ kind: 'behaviour', askedCents: 300, statement: { rider: 'He shouted' } });
    expect(saved().entries[0]!.said).toHaveLength(1);
  });

  it('may both sign the same yes. The program takes one, and nobody hears of trouble', async () => {
    let twice = 0;
    for (const [early, late] of [[0, 0], [0, 0], [0, 0], [0, 1], [1, 0], [2, 0], [0, 4], [3, 3]] as const) {
      const { a, b } = await twoTabs();
      await a.driver.setOnline(true);
      await until(() => b.driver.online());
      const { ride: id, told } = town.request();
      town.say(id, { what: 'request', request: told });
      await until(() => a.driver.currentOffer() && b.driver.currentOffer());
      const yes = (s: TownServices) => s.driver.acceptOffer(id).then(() => 'done', (error: { code: string }) => error.code);
      const one = yes(a);
      await wait(early);
      town.say(id, { what: 'request_gone' });
      const two = yes(b);
      await wait(late);
      expect(['done', 'not_known_yet', 'offer_gone']).toEqual(expect.arrayContaining(await Promise.all([one, two])));
      await until(() => [a, b].every((s) => s.network.ride(id)?.state === 'on_the_way'));
      const signed = new Set(town.sent().filter(({ message }) => readMessage(fromBase64(message)).ride === id).map((x) => x.signature)).size;
      if (signed > 1) twice += 1;
      expect([a.town.trouble(), b.town.trouble(), saved().entries.length, saved().entries[0]!.intent, saved().request]).toEqual([null, null, 1, null, null]);
      await quiet();
      a.stop();
      b.stop();
      town = createFakeTown();
      shared = sharedStorage();
    }
    expect(twice).toBeLessThanOrEqual(8); // it happens or not: that is up to the moment
  });

  it('show the same money, also if it came in the moment in which the other one saved', async () => {
    const { a, b } = await twoTabs();
    for (const [n, times] of [0, 1, 3, 10].entries()) {
      when(a, () => a.money.free() > 10_000 + n * 500, () => busy(b, times));
      await a.money.add(500);
      const all = 10_000 + (n + 1) * 500;
      await until(() => a.money.free() === all && b.money.free() === all, 1000);
      await wait(30);
      expect([a, b].map((s) => [s.money.free(), s.money.lines().length])).toEqual([[all, n + 2], [all, n + 2]]);
    }
    await quiet();
  });

  it('keep the price that a person has just been shown, whatever the other tab does', async () => {
    const { a, b } = await twoTabs();
    for (const times of [1, 1, 1, 1, 1, 1, 3, 10]) {
      const { quote, pickupMinutes } = await a.network.quote(TRIP.pickup, TRIP.dropoff, NEEDS);
      busy(b, times);
      await wait(30);
      const ride = await a.network.book({ ...TRIP, needs: NEEDS, quoteId: quote.id, pickupMinutes });
      expect(ride.state).toBe('searching');
      await a.network.act(ride.id, { type: 'cancel', by: 'rider' });
      await until(() => b.money.free() === 10_000 && b.network.activeRide('rider') === null);
    }
    await quiet();
  });
});
