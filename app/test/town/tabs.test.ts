import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TownServices } from '../../src/adapters/town';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink } from '../../src/adapters/town/link';
import { toBase64 } from '../../src/adapters/town/chain/bytes';
import type { World } from '../../src/adapters/town/world';
import { NEEDS, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, rideData, type FakeTown } from './fakeTown';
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
/** Nobody saves or asks any more, but for the news. */
async function quiet(): Promise<void> {
  const now = () => [saved().stamp.revision, town.asked.filter((x) => x.call === 'join' || x.call === 'hello').length];
  const before = now();
  await wait(250);
  const [saves, calls] = now().map((n, i) => n - before[i]!);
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
    const { givenUp: _unknown, ...before } = saved();
    const { id } = await book(s);
    await wait(100);
    town.lose = () => 'question'; // nothing the town says makes this tab save again
    await wait(600);
    await saveElsewhere(before as World, saved().stamp.revision + 100);
    await wait(50);
    expect(saved().entries.map((e) => e.id)).toEqual([id]);
    expect(s.network.activeRide('rider')?.id).toBe(id);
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
