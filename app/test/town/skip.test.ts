import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Call, Calls, Skipped } from '../../../town/protocol';
import type { TownServices } from '../../src/adapters/town';
import { createLink, type Fetch } from '../../src/adapters/town/link';
import { memoryStorage } from '../sim/helpers';
import { createFakeTown, type FakeTown } from './fakeTown';
import { begun, book, until } from './phone';

// The town goes on by itself between a tap on "Skip ahead" and the skip. What was tapped on goes along, so that the town
// can refuse if it is over; otherwise one tap could pass over the ten minutes at the pickup, and the driver leaves.

const wait = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });

describe('a tap that comes too late', () => {
  let town: FakeTown;
  let s: TownServices;
  let asked: Calls['skip']['ask'][];
  let answer: (n: number) => Skipped['skipped']; // to the first skip, the second, ...
  let slow: number;
  const fetch: Fetch = async (url, init) => {
    const { call, ask } = JSON.parse(init.body) as { call: Call; ask: unknown };
    if (call !== 'skip') {
      const reply = await town.fetch(url, init);
      if (call === 'accounts') await wait(slow);
      return reply;
    }
    asked.push(ask as Calls['skip']['ask']);
    const skipped = answer(asked.length);
    return { json: async () => ({ ok: { skipped } }) };
  };
  beforeEach(async () => {
    town = createFakeTown();
    asked = [];
    slow = 0;
    answer = () => 'done';
    s = await begun({ link: createLink('http://localhost:8230/town', fetch), storage: memoryStorage() });
  });
  afterEach(() => s.stop());
  const news = async () => {
    const reply = await town.fetch('', { method: 'POST', headers: {}, body: JSON.stringify({ call: 'news', ask: { town: town.number, after: 0, wait: false } }) } as Parameters<Fetch>[1]);
    return ((await reply.json()) as { ok: Calls['news']['answer'] }).ok;
  };
  const accept = (id: string) => town.move(id, 'on_the_way', town.driver, { acceptedAt: 1_800_000_000 });

  it('tells the town the last news on the page and the time of the tap', async () => {
    const { id } = await book(s);
    await wait(50);
    const { n, clock } = await news();
    s.practice!.skipToNextDeadline(id);
    await until(() => asked.length === 1);
    expect(asked[0]!.tapped!.after).toBe(n);
    expect(Math.abs(asked[0]!.tapped!.at - clock.now)).toBeLessThan(2000);
  });

  it('does not name news that is heard while the accounts are read: the page may not show it yet', async () => {
    const { id } = await book(s);
    await wait(50);
    const { n } = await news();
    slow = 200;
    s.practice!.skipToNextDeadline(id);
    setTimeout(() => accept(id), 160); // when they have been answered, and are on their way
    await until(() => asked.length === 1);
    expect(asked[0]!.tapped!.after).toBe(n);
  });

  it('is not repeated when the ride has gone on in the meantime', async () => {
    const { id } = await book(s);
    answer = () => { accept(id); return 'news'; };
    s.practice!.skipToNextDeadline(id);
    await until(() => s.network.ride(id)!.state === 'on_the_way');
    await wait(300);
    expect(asked).toHaveLength(1);
  });

  it('is asked again, with the newer news, when nothing on the page has changed', async () => {
    const { id } = await book(s);
    answer = (n) => {
      if (n > 1) return 'done';
      town.say(id, { what: 'stopped', metersFromDropoff: 40 }); // no page shows that
      return 'news';
    };
    s.practice!.skipToNextDeadline(id);
    await until(() => asked.length === 2);
    await wait(300);
    expect(asked).toHaveLength(2);
    expect(asked[1]!.tapped!.after).toBeGreaterThan(asked[0]!.tapped!.after);
    expect(asked[1]!.tapped!.at).toBe(asked[0]!.tapped!.at); // still the same tap
  });

  it('ends when the time the page waited for is over', async () => {
    const { id } = await book(s);
    answer = () => 'over';
    s.practice!.skipToNextDeadline(id);
    await until(() => asked.length === 1);
    await wait(300);
    expect(asked).toHaveLength(1);
  });
});

const url = process.env.TOWN_URL;
it.skipIf(!url)('at 60 times the speed, tapping all the time never makes the driver leave', async () => {
  const link = createLink(url!, globalThis.fetch as unknown as Fetch);
  const ends = await Promise.all(Array.from({ length: 16 }, async (_, i) => {
    await wait(i * 130);
    const s = await begun({ link, storage: memoryStorage() });
    s.practice!.setSpeed(60);
    const { id } = await book(s);
    const state = () => s.network.ride(id)!.state;
    for (const end = Date.now() + 40_000; ['searching', 'on_the_way', 'arrived'].includes(state()) && Date.now() < end;) {
      s.practice!.skipToNextDeadline(id);
      await wait(400);
    }
    const last = state();
    s.stop();
    return last;
  }));
  expect(ends).toEqual(ends.map(() => 'in_trip'));
}, 90_000);

it.skipIf(!url)('a neighbor does not lose the time to answer when the seats are given out just before the skip', async () => {
  for (let person = 0; person < 40; person += 1) {
    let early = 0; // skips of the app before which the town goes on by itself
    const answers: string[] = [];
    const link = createLink(url!, async (to, init) => {
      const { call, ask } = JSON.parse(init.body) as { call: Call; ask: Calls['skip']['ask'] };
      const own = call === 'skip' && early > 0;
      if (own) {
        early -= 1;
        await globalThis.fetch(to, { ...init, body: JSON.stringify({ call, ask: { town: ask.town, ride: ask.ride } }) } as RequestInit);
      }
      const reply = await globalThis.fetch(to, init as RequestInit);
      if (own) answers.push(((await reply.clone().json()) as { ok: Skipped }).ok.skipped);
      return reply as Awaited<ReturnType<Fetch>>;
    });
    const s = await begun({ link, storage: memoryStorage() });
    try {
      const unanswered = () => s.review.cases().find((c) => c.myVote === null && !c.result);
      for (let i = 0; i < 8 && !(await until(unanswered, 2500).catch(() => null)); i += 1) s.practice!.skipToNextDeadline(null);
      const { id } = unanswered()!;
      await s.review.vote(id, 5000, null);
      const seat = () => s.review.cases().find((c) => c.id === id)!.seat;
      const { closesAt } = s.review.cases().find((c) => c.id === id)!;
      early = 1;
      for (let i = 0; i < 12 && seat() === 'waiting'; i += 1) {
        s.practice!.skipToNextDeadline(id);
        await wait(700);
        early = seat() === 'waiting' ? 1 : 0;
      }
      expect(answers.filter((a) => a !== 'news')).toEqual([]);
      expect(s.practice!.now() - closesAt).toBeLessThan(5 * 60_000); // before, two days later, and the seat was lost
      if (seat() !== 'seated' || answers.length === 0) continue; // the lot fell on others
      return;
    } finally {
      s.stop();
    }
  }
  throw new Error('never one of the five');
}, 180_000);
