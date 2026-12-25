import { expect, it } from 'vitest';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink } from '../../src/adapters/town/link';
import { fromBase64 } from '../../src/adapters/town/chain/bytes';
import type { World } from '../../src/adapters/town/world';
import { seeded, sharedStorage, signIn } from '../sim/helpers';
import { createFakeTown, readMessage } from './fakeTown';
import { begun, openPhone, until } from './phone';

// A driver with two tabs who does whatever the dice say, while the other tab saves in the same moment. The dice are the
// same every time; what differs from run to run is only how fast the computer is.

const RUNS = Number(process.env.RUNS ?? 24); // side by side, because most of the time they wait
const RIDES = 3;

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

async function drive(seed: number): Promise<string[]> {
  const dice = seeded(seed);
  const pick = <T>(...all: T[]): T => all[Math.floor(dice() * all.length)]!;
  const town = createFakeTown();
  const shared = sharedStorage();
  const phone = () => ({ link: createLink('http://localhost:8230/town', town.fetch), ...shared.tab() });
  const tabs = [await begun(phone(), 'driver'), await openPhone(phone())];
  const saved = (): World => JSON.parse(shared.memory.data.get(TOWN_KEY)!) as World;
  await tabs[0]!.account.update({ savedPlaces: [] }); // their own home has the same address as this rider's
  await until(() => tabs.every((s) => s.account.me()?.savedPlaces.length === 0));
  const log: string[] = [];
  const over: string[] = []; // offers with an answer
  const secrets: string[] = []; // of riders whose ride is over
  let twice = 0; // steps that both tabs were told to make at once

  /** What a person sees in one tab. */
  const page = (s: (typeof tabs)[number]): string => JSON.stringify([
    s.signIn.session()?.contact, s.account.me()?.firstName, s.driver.online(), s.driver.currentOffer()?.ride.id, s.driver.lastRide()?.id, s.money.free(), s.town.trouble(),
    s.network.myRides('driver').map((r) => [r.id, r.state, r.rider.firstName]),
  ]);
  async function check(what: string): Promise<void> {
    log.push(what);
    const story = `dice ${seed}: ${log.join(', ')}`;
    await until(() => page(tabs[0]!) === page(tabs[1]!), 4000).catch(() => {});
    expect(page(tabs[1]!), `${story}: the tabs differ`).toBe(page(tabs[0]!));
    await wait(20);
    const texts = [...shared.memory.data.values()].join();
    expect([saved().request?.id, ...tabs.map((s) => s.driver.currentOffer()?.ride.id)].filter((id) => id && over.includes(id)), `${story}: an offer is back`).toEqual([]);
    expect(secrets.filter((secret) => texts.includes(secret)), `${story}: still saved`).toEqual([]);
    const steps = town.sent().map(({ message }) => readMessage(fromBase64(message))).map(({ call, ride }) => `${call} ${ride}`);
    const bytes = new Set(town.sent().map(({ message }) => message));
    expect(bytes.size - new Set(steps).size, `${story}: a step was made twice`).toBeLessThanOrEqual(twice);
  }
  /** One tab does something. The other one saves in the same moment, and the first may be closed right after, or in the middle. */
  async function act(what: string, work: (s: (typeof tabs)[number]) => Promise<unknown>): Promise<void> {
    const [mine, times, when, closes] = [pick(0, 1), pick(0, 1, 1, 3, 10), pick('first', 'each'), pick('no', 'no', 'after', 'within')];
    const [s, other] = [tabs[mine]!, tabs[1 - mine]!];
    let done = false;
    const off = s.network.subscribe(() => {
      if (done && when === 'first') return;
      done = true;
      for (let n = 0; n < times; n += 1) void other.account.update({ firstName: `Ana${n}` }).catch(() => {});
      if (closes === 'within') setTimeout(() => s.stop(), pick(0, 1, 5));
    });
    const working = work(s).catch((error: unknown) => { if (closes !== 'within') throw error; });
    await (closes === 'within' ? Promise.race([working, wait(150)]) : working);
    off();
    if (closes !== 'no') {
      s.stop();
      tabs[mine] = await openPhone(phone());
      await until(() => tabs[mine]!.town.trouble() === null && (!saved().signedIn || tabs[mine]!.money.free() > 0));
      await wait(30);
    }
    log.push(`${what} (tab ${mine}, ${times} ${when}, closes: ${closes})`);
  }

  for (let n = 0; n < RIDES; n += 1) {
    for (const s of tabs) await until(() => s.money.free() > 0);
    await act('online', (s) => s.driver.setOnline(true));
    if (!tabs[0]!.driver.online()) await tabs[0]!.driver.setOnline(true); // closed too early
    await check('is online');
    const { ride: id, told } = town.request();
    town.say(id, { what: 'request', request: told });
    await until(() => tabs.every((s) => s.driver.currentOffer()?.ride.id === id)).catch(() => { throw new Error(`dice ${seed}: ${log.join()}: no offer`); });
    const state = () => tabs[0]!.network.ride(id)?.state;
    const chain = () => town.rides.get(id)!.state;
    /** Until it has happened: a tab that was closed in the middle may have done nothing. */
    const step = async (what: string, from: string, work: (s: (typeof tabs)[number]) => Promise<unknown>) => {
      const both = pick(true, false, false, false); // the person taps in both tabs, as fast as they can
      if (both) twice += 1;
      await act(what, (s) => (both ? Promise.any([work(s), ...tabs.filter((o) => o !== s).map(work)]) : work(s)));
      log.push(both ? 'in both' : 'in one');
      await wait(chain() === from ? 60 : 0);
      if (chain() === from) await work(tabs[0]!).catch(() => {}); // or the other tab is at it already
      await until(() => chain() !== from && state() !== from && tabs.every((s) => s.network.ride(id)?.state === chain()), 5000)
        .catch(() => { throw new Error(`dice ${seed}: ${log.join()}: ${chain()} on the chain, ${tabs.map((s) => s.network.ride(id)?.state).join()} in the tabs`); });
    };
    const how = pick('declines', 'stops', 'cancels', 'cancels there', 'drives', 'drives');
    const names = [told.rider.firstName, told.terms.pickup.name, told.salt];
    secrets.length = 0; // the next rider has the same name
    if (how === 'declines' || how === 'stops') {
      const answer = (s: (typeof tabs)[number]) => (how === 'stops' ? s.driver.setOnline(false) : s.driver.declineOffer(id));
      await act(how, answer);
      const [first] = tabs;
      if (first!.driver.currentOffer()) await answer(first!);
    } else {
      await step('accepts', 'booked', (s) => s.driver.acceptOffer(id));
      over.push(id);
      await check('on the way');
      if (how === 'cancels') await step('cancels', 'on_the_way', (s) => s.network.act(id, { type: 'cancel', by: 'driver' }));
      else {
        await step('arrives', 'on_the_way', (s) => s.network.act(id, { type: 'driver_arrives', by: 'driver' }));
        await check('there');
        if (how === 'cancels there') town.settle(id, 'cancelled', 'cancel', town.rider);
        else {
          town.move(id, 'in_trip', town.rider, { startedAt: town.rides.get(id)!.arrivedAt! + 1 });
          await until(() => tabs.every((s) => s.network.ride(id)?.state === 'in_trip'));
          await check('driving');
          await step('ends', 'in_trip', (s) => s.network.act(id, { type: 'end', by: 'driver' }));
        }
      }
    }
    over.push(id);
    secrets.push(...names);
    await until(() => tabs.every((s) => ['cancelled', 'ended', undefined].includes(s.network.ride(id)?.state)));
    await check('over');
    if (pick(true, false) && chain() === 'ended') {
      town.settle(id, 'settled', 'rider', town.rider);
      await until(() => tabs.every((s) => s.network.ride(id)?.state === 'settled'));
      await act('has seen it', (s) => s.driver.markSeen(id));
      await check('paid');
    }
    if (pick(true, false, false)) {
      await act('signs out', (s) => s.signIn.signOut());
      if (tabs[0]!.signIn.session()) await tabs[0]!.signIn.signOut();
      await until(() => tabs.every((s) => !s.signIn.session()));
      await check('signed out');
      await signIn(tabs[pick(0, 1)]!);
      await until(() => tabs.every((s) => s.signIn.session() && s.money.free() > 0));
      await check('back again');
    }
  }
  await wait(300);
  const before = saved().stamp.revision;
  await wait(300);
  expect(saved().stamp.revision - before, `dice ${seed}: ${log.join()}: the tabs go on saving`).toBeLessThanOrEqual(2);
  tabs.forEach((s) => s.stop());
  return log;
}

it('a driver with two tabs: no offer comes back, no rider stays, no step is made twice, and both tabs agree', { timeout: 90_000 }, async () => {
  const from = Number(process.env.DICE ?? 1);
  const runs = await Promise.allSettled(Array.from({ length: RUNS }, (_, i) => drive(from + i)));
  expect(runs.flatMap((r) => (r.status === 'rejected' ? [String(r.reason)] : []))).toEqual([]);
});
