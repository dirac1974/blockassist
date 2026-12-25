import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Call } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import { TOWN_KEY } from '../../src/adapters/town/engine';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import type { Entry, World } from '../../src/adapters/town/world';
import { sharedStorage } from '../sim/helpers';
import { createFakeTown, type FakeTown } from './fakeTown';
import { begun, book, until } from './phone';

// Another tab can end a decision that this one is still sending: what it tried has failed there, or it has given up. Then
// nobody sends this step any more, and the person must not be told that it has worked unless the chain shows it.

let town: FakeTown;
let shared: ReturnType<typeof sharedStorage>;
let s: TownServices;
let hold: Call | null;
let held: (() => void) | null;
let tooLate: boolean; // the block of what is sent is too old, so the town does nothing with it
let late: number; // how often that was so
const fetch: Fetch = async (url, init) => {
  const { call } = JSON.parse(init.body) as { call: Call };
  if (call === hold) {
    hold = null;
    await new Promise<void>((done) => { held = done; });
  }
  if (call === 'send' && tooLate && ++late) return { json: async () => ({ ok: { sent: 'sign_again' } }) };
  return town.fetch(url, init);
};
beforeEach(() => { town = createFakeTown(); shared = sharedStorage(); hold = null; held = null; tooLate = false; late = 0; });
afterEach(() => s.stop());

const begin = async (mode: 'rider' | 'driver'): Promise<void> => { s = await begun({ link: createLink('http://localhost:8230/town', fetch), ...shared.tab() }, mode); };
const saved = (): World => JSON.parse(shared.memory.data.get(TOWN_KEY)!) as World;
const mine = (id: string): Entry => saved().entries.find((e) => e.id === id)!;
const sent = () => town.sent().length;
/** Another tab has ended whatever is decided for this ride. */
async function endElsewhere(id: string, also: Partial<Entry> = {}): Promise<void> {
  const world = saved();
  const entry = world.entries.find((e) => e.id === id)!;
  Object.assign(entry, { ended: entry.intent!.decidedAt, intent: null, ...also });
  await shared.tab().storage.setItem(TOWN_KEY, JSON.stringify({ ...world, stamp: { ...world.stamp, revision: world.stamp.revision + 100, by: 'elsewhere' } }));
  await new Promise((done) => { setTimeout(done, 40); }); // until this one has heard of it
  expect(mine(id).intent).toBeNull();
}

/** Another tab was told the same in the same moment, and its decision counts now. It has not signed anything yet. */
async function replaceElsewhere(id: string): Promise<void> {
  const world = saved();
  const entry = world.entries.find((e) => e.id === id)!;
  entry.intent = { ...entry.intent!, message: null, signature: null, decidedAt: entry.intent!.decidedAt + 1 };
  await shared.tab().storage.setItem(TOWN_KEY, JSON.stringify({ ...world, stamp: { ...world.stamp, revision: world.stamp.revision + 100, by: 'elsewhere' } }));
  await until(() => mine(id).intent?.message === null);
  await new Promise((done) => { setTimeout(done, 40); });
}

const WAY = ['on_the_way', 'arrived', 'in_trip', 'ended'] as const;
const TIMES = { on_the_way: 'acceptedAt', arrived: 'arrivedAt', in_trip: 'startedAt', ended: 'endedAt' } as const;
async function goOn(id: string, to: typeof WAY[number]): Promise<void> {
  for (const state of WAY.slice(WAY.indexOf(town.rides.get(id)!.state as 'arrived') + 1, WAY.indexOf(to) + 1)) town.move(id, state, town.driver, { [TIMES[state]]: town.rides.get(id)!.bookedAt + 1 });
  await until(() => s.network.ride(id)?.state === to);
}
async function asRider(to: typeof WAY[number] | null): Promise<string> {
  await begin('rider');
  const { id } = await book(s);
  if (to) await goOn(id, to);
  return id;
}
async function asDriver(to: typeof WAY[number] | null): Promise<string> {
  await begin('driver');
  await s.driver.setOnline(true);
  const { ride: id, told } = town.request();
  town.say(id, { what: 'request', request: told });
  await until(() => s.driver.currentOffer());
  if (to) {
    await s.driver.acceptOffer(id);
    await goOn(id, to);
  }
  return id;
}
const REPORT = { type: 'report', by: 'rider', kind: 'behaviour', askedCents: 300, statement: 'He shouted' } as const;
async function inDispute(): Promise<string> {
  const id = await asRider('ended');
  await s.network.act(id, REPORT);
  return id;
}

const STEPS: [string, () => Promise<string>, (id: string) => Promise<unknown>][] = [
  ['accepting', () => asDriver(null), (id) => s.driver.acceptOffer(id)],
  ['arriving', () => asDriver('on_the_way'), (id) => s.network.act(id, { type: 'driver_arrives', by: 'driver' })],
  ['ending the ride', () => asDriver('in_trip'), (id) => s.network.act(id, { type: 'end', by: 'driver'})],
  ['cancelling', () => asRider(null), (id) => s.network.act(id, { type: 'cancel', by: 'rider' })],
  ['"All good"', () => asRider('ended'), (id) => s.network.act(id, { type: 'all_good', by: 'rider' })],
  ['asking for money back', () => asRider('ended'), (id) => s.network.act(id, REPORT)],
  ['an offer', inDispute, (id) => s.network.act(id, { type: 'offer', by: 'rider', refundCents: 200 })],
  ['giving in', inDispute, (id) => s.network.concede(id)],
];
const code = (work: Promise<unknown>) => work.then(() => 'it has worked', (error: { code?: string }) => error.code ?? String(error));

describe.each(STEPS)('%s, when another tab ends the decision', (_name, ready, act) => {
  it('before anything was sent: says so, and can be done again', async () => {
    const id = await ready();
    const [before, { report, said }] = [sent(), mine(id) ?? { report: null, said: [] }];
    hold = 'blockhash';
    const done = code(act(id));
    await until(() => held);
    await endElsewhere(id);
    held!();
    expect(await done).toBe('no_answer');
    expect(sent()).toBe(before);
    expect([mine(id).report, mine(id).said]).toEqual([report, said]); // no words about something that nobody was told
    expect(await code(act(id))).toBe('it has worked');
    expect(sent()).toBeGreaterThan(before);
  });

  it('after it was sent: does not say that it has worked, nor that nothing was sent', async () => {
    const id = await ready();
    town.lose = (call) => (call === 'send' ? 'question' : null);
    hold = 'send';
    const done = code(act(id));
    await until(() => held);
    await endElsewhere(id);
    held!();
    expect(await done).toBe('not_known_yet');
  });

  it('and the chain has it: it has worked', async () => {
    const id = await ready();
    town.lose = (call) => (call === 'send' ? 'answer' : null);
    hold = 'send';
    const done = code(act(id));
    await until(() => held);
    await endElsewhere(id);
    held!();
    expect(await done).toBe('it has worked');
  });
});

describe.each(STEPS)('%s, when it was sent and the decision of another tab takes its place', (_name, ready, act) => {
  it('does not say that nothing was sent, if the town does not answer after that', async () => {
    const id = await ready();
    let silent = false;
    town.lose = (call) => (!silent ? null : call === 'send' ? 'answer' : 'question');
    hold = 'send';
    const done = code(act(id));
    await until(() => held);
    silent = true;
    await replaceElsewhere(id);
    held!();
    expect(await done).toBe('not_known_yet');
  });
});

it('a message that came too late for its block has not been sent, if no new one can be signed', async () => {
  const id = await asDriver('on_the_way');
  tooLate = true;
  hold = 'send';
  const done = code(s.network.act(id, { type: 'driver_arrives', by: 'driver' }));
  await until(() => held);
  town.lose = (call) => (call === 'blockhash' ? 'question' : null);
  held!();
  expect(await done).toBe('no_answer');
});

it('and if an earlier message may still arrive, nobody says that nothing was sent', async () => {
  const id = await asDriver('on_the_way');
  hold = 'send';
  const done = code(s.network.act(id, { type: 'driver_arrives', by: 'driver' }));
  await until(() => held);
  await replaceElsewhere(id);
  town.lose = (call) => {
    if (call === 'blockhash') return late > 0 ? 'question' : null;
    if (call !== 'send') return 'question';
    tooLate = true; // the next one: that of the other tab
    return 'answer';
  };
  held!();
  expect(await done).toBe('not_known_yet');
  expect(late).toBe(1);
});

it('a yes to a ride that was cancelled meanwhile has not worked, also if another tab has seen that first', async () => {
  const id = await asDriver(null);
  hold = 'blockhash';
  const done = code(s.driver.acceptOffer(id));
  await until(() => held);
  const { account } = mine(id);
  town.settle(id, 'cancelled', 'cancel', town.rider);
  await until(() => mine(id).account !== account);
  await endElsewhere(id);
  held!();
  expect(await done).toBe('not_allowed_now');
});

it('a step that this one has not sent yet, and that the chain has through another tab, has worked', async () => {
  const id = await asDriver('on_the_way');
  hold = 'blockhash';
  const done = code(s.network.act(id, { type: 'driver_arrives', by: 'driver' }));
  await until(() => held);
  const { account } = mine(id);
  town.move(id, 'arrived', town.driver, { arrivedAt: town.rides.get(id)!.bookedAt + 1 });
  await until(() => mine(id).account !== account);
  await until(() => mine(id).intent === null);
  held!();
  expect(await done).toBe('it has worked');
});

it('a booking that another tab has sent and then given up may still arrive', async () => {
  await begin('rider');
  hold = 'blockhash';
  const done = code(book(s));
  await until(() => held);
  const { id } = saved().entries[0]!;
  await endElsewhere(id, { sent: true });
  held!();
  expect(await done).toBe('not_known_yet');
});
