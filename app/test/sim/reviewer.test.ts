import { RULES, listsOf, reasonsNotListed, reasonsToMiss, type VoteChoice } from '@blockassist/core';
import { describe, expect, it } from 'vitest';
import type { SimServices } from '../../src/adapters/sim';
import { CAST_DRIVERS, CAST_RIDERS, NEIGHBORS } from '../../src/adapters/sim/cast';
import { STORIES } from '../../src/adapters/sim/cases.data';
import { SEED_HISTORY } from '../../src/adapters/sim/community';
import { HOUR, MINUTE, memoryStorage, onboarded, open, pass, signIn, savedWorld, until, useFakeTime } from './helpers';

useFakeTime();

const waiting = (s: SimServices) => s.review.cases().filter((c) => c.myVote === null && !c.result);
const next = async (s: SimServices) => { await until(() => waiting(s).length > 0, 10 * MINUTE); return waiting(s)[0]!; };

describe('the reviewer desk', () => {
  it('has two cases for a new neighbor, and none before the welcome', async () => {
    const s = await open();
    await pass(MINUTE);
    expect(s.review.cases()).toEqual([]);
    await signIn(s);
    await pass(MINUTE);
    expect(s.review.cases()).toEqual([]);
    await s.account.update({ firstName: 'Ana', onboarded: true });
    await pass(1000);
    expect(s.review.cases()).toHaveLength(2);
    for (const c of s.review.cases()) {
      expect(c).toMatchObject({ myVote: null, result: null });
      expect(c.when).toMatch(/^(Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day (morning|afternoon|evening|night)$/);
      expect(c.closesAt).toBeGreaterThan(s.practice!.now() + 10 * HOUR);
      expect(c.sketch.length).toBeGreaterThan(2); // real streets, also offline: an estimate has only two points
      expect(c.planned.miles).toBeGreaterThan(0);
      expect(c.statements.rider ?? c.statements.driver).toBeTruthy();
    }
    expect(new Set(s.review.cases().map((c) => c.kind)).size).toBe(2);
  });

  it('counts the vote as one of five and lets the rules find the middle', async () => {
    const others: VoteChoice[] = [0, 2500, 7500, 10000];
    const s = await onboarded({ script: { neighborSaysYes: true, neighborVotes: (i) => others[i - 1]! } });
    const { id, fareCents } = await next(s);
    await s.review.vote(id, 5000, ' It was a long walk. ');
    const mine = () => s.review.cases().find((c) => c.id === id)!;
    expect(mine()).toMatchObject({ myVote: 5000, result: null });
    expect(s.review.credits()).toBe(100);
    await expect(s.review.vote(id, 0, null)).rejects.toMatchObject({ code: 'already_voted' });
    await expect(s.review.recuse(id)).rejects.toMatchObject({ code: 'already_voted' });
    expect(await until(() => mine().result)).toBeLessThanOrEqual(61_000);
    expect(mine().result).toEqual({ how: 'panel', gaveIn: null, refundCents: Math.ceil(fareCents / 2), votes: [0, 2500, 5000, 7500, 10000] });
    expect(s.review.credits()).toBe(100);
  });

  it('lets the others decide when a neighbor steps aside, without credit or penalty', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage, script: { neighborSaysYes: true, neighborVotes: () => 2500 } });
    const { id } = await next(s);
    await s.review.recuse(id);
    expect(s.review.cases().some((c) => c.id === id)).toBe(false);
    await s.saved();
    const { seats } = savedWorld(storage).entries.find((e) => e.ride.id === id)!.ride.problem!.panel!;
    expect(seats).toHaveLength(4);
    expect(seats.some((x) => x.reviewerId === s.account.me()!.id)).toBe(false);
    expect(s.review.credits()).toBe(0);
    const { panels } = s.review.community();
    await until(() => s.review.community().panels === panels + 1, 2 * MINUTE);
    await until(() => waiting(s).length === 2, 5 * MINUTE);
    await expect(s.review.vote(id, 0, null)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is decided by the others when nobody answers in time', async () => {
    const s = await onboarded({ script: { neighborSaysYes: true, neighborVotes: () => 2500 } });
    const { id } = await next(s);
    const { panels } = s.review.community();
    s.practice!.skipToNextDeadline(id);
    expect(s.review.cases().some((c) => c.id === id)).toBe(false);
    expect(s.review.community().panels).toBeGreaterThan(panels);
  });

  it('goes to other people when too few of this group could tell', async () => {
    const storage = memoryStorage();
    const s = await onboarded({ storage, script: { neighborSaysYes: true, neighborVotes: () => 'cannot_tell' } });
    const { id } = await next(s);
    await s.review.vote(id, 5000, null);
    expect(s.review.credits()).toBe(100);
    const entry = async () => { await s.saved(); return savedWorld(storage).entries.find((e) => e.ride.id === id)!; };
    await until(() => !s.review.cases().some((c) => c.id === id), 2 * MINUTE);
    expect((await entry()).ride.problem!.panel).toMatchObject({ round: 1, phase: 'waiting' });
    s.practice!.skipToNextDeadline(id);
    expect((await entry()).invited).not.toContain(s.account.me()!.id);
    expect(new Set((await entry()).invited).size).toBe(20);
  });

  it('never has more than two to answer and six open, and tells every story before one comes again', async () => {
    const s = await onboarded();
    const kinds = new Set<string>();
    const texts: string[] = [];
    for (let i = 0; i < STORIES.length; i++) {
      const c = await next(s);
      kinds.add(c.kind);
      texts.push(c.statements.rider!);
      await s.review.vote(c.id, 2500, null);
      expect(waiting(s).length).toBeLessThanOrEqual(2);
      expect(s.review.cases().filter((x) => !x.result).length).toBeLessThanOrEqual(6);
    }
    expect(new Set(texts).size).toBe(STORIES.length);
    expect(kinds.size).toBeGreaterThanOrEqual(6);
  });

  it('brings no seventh case while six wait for the others', async () => {
    const s = await onboarded({ script: { neighborSaysYes: true, neighborVotes: () => null } });
    const open = () => s.review.cases().filter((c) => !c.result);
    for (let i = 0; i < 6; i++) await s.review.vote((await next(s)).id, 2500, null);
    expect(open()).toHaveLength(6);
    await pass(30 * MINUTE);
    expect(open()).toHaveLength(6);
    s.practice!.skipToNextDeadline(open()[0]!.id);
    expect(open().length).toBeLessThan(6);
    await next(s);
  });

  it('keeps the case when the answer is not one of the choices', async () => {
    const s = await onboarded();
    const { id } = await next(s);
    await expect(s.review.vote(id, 1234 as VoteChoice, null)).rejects.toMatchObject({ code: 'invalid_amount' });
    expect(s.review.credits()).toBe(0);
    await s.review.vote(id, 0, null);
    expect(s.review.credits()).toBe(100);
  });

  it('says how late the car came, on every case', async () => {
    const s = await onboarded();
    const late = new Map<string, number | null>();
    for (let i = 0; i < STORIES.length; i++) {
      const c = await next(s);
      late.set(c.statements.rider!, c.pickupLateMinutes);
      await s.review.recuse(c.id);
    }
    expect(late.size).toBe(STORIES.length);
    for (const story of STORIES) expect(late.get(story.rider!.en)).toBe(story.lateBy ?? 0);
  });

  it('gives away nothing about the people: no names, places or exact times', async () => {
    const s = await onboarded();
    let detours = 0;
    const names = [...CAST_DRIVERS, ...CAST_RIDERS].map((p) => p.firstName);
    const places = s.places.suggestions().flatMap((p) => [p.name, p.detail]);
    for (let i = 0; i < STORIES.length; i++) {
      const c = await next(s);
      const text = JSON.stringify(c);
      for (const secret of [...names, ...places, 'Practice home', '-115.', 'neighbor-', 'rider-', 'driver-']) expect(text).not.toContain(secret);
      expect(c.plannedSketch.length).toBeGreaterThan(1);
      if (c.kind === 'wrong_route' && JSON.stringify(c.plannedSketch) !== JSON.stringify(c.sketch)) {
        detours += 1;
        const size = (k: 'x' | 'y') => Math.max(...c.plannedSketch.map((p) => p[k])) - Math.min(...c.plannedSketch.map((p) => p[k]));
        expect(Math.max(size('x'), size('y'))).toBeLessThan(0.95); // the detour is the bigger one in their common frame
      }
      await s.review.recuse(c.id);
    }
    expect(detours).toBe(STORIES.filter((story) => story.via).length);
  });

  it('speaks Spanish to somebody who chose Spanish', async () => {
    let lang: 'en' | 'es' = 'en';
    const s = await onboarded({ language: () => lang });
    const { id } = await next(s);
    const english = s.review.cases().find((c) => c.id === id)!;
    lang = 'es';
    const spanish = s.review.cases().find((c) => c.id === id)!;
    expect(spanish.when).toMatch(/ por la (mañana|tarde|noche)$/);
    expect(spanish.statements).not.toEqual(english.statements);
    expect({ ...spanish, when: '', statements: null }).toEqual({ ...english, when: '', statements: null });
  });
});

describe('community totals', () => {
  it('starts with the invented history and adds what really happened here', async () => {
    const s = await onboarded({ script: { neighborSaysYes: true, neighborVotes: () => 10000 } });
    const before = s.review.community();
    expect(before.simulated).toBe(true);
    expect(before.panels).toBe(SEED_HISTORY.filter((r) => r.how === 'panel').length);
    expect(before.outcomes.reduce((n, o) => n + o.count, 0)).toBe(before.panels);
    const { id } = await next(s);
    await s.review.vote(id, 10000, null);
    await until(() => s.review.cases().find((c) => c.id === id)!.result);
    const after = s.review.community();
    expect(after.panels).toBe(before.panels + 1);
    expect(after.outcomes.at(-1)).toEqual({ bps: 10000, count: before.outcomes.at(-1)!.count + 1 });
    expect(after.agreedShare).toBeLessThan(before.agreedShare);
  });

  it('has a practice pool with enough people on both lists, and some who may not decide', () => {
    expect(NEIGHBORS).toHaveLength(60);
    const { riders, drivers } = listsOf(NEIGHBORS);
    expect(Math.min(riders.length, drivers.length)).toBeGreaterThanOrEqual(RULES.panel.minList);
    expect(riders.some((id) => drivers.includes(id))).toBe(true);
    expect(new Set(NEIGHBORS.flatMap(reasonsNotListed))).toEqual(new Set(['identity_not_checked', 'account_too_new', 'too_few_rides']));
    expect(new Set(NEIGHBORS.flatMap(reasonsToMiss))).toEqual(new Set(['staff', 'resting']));
  });

  it('has an invented history that the rules allow', () => {
    const [first, last, again] = [37, 85, 104];
    for (const { how, hours } of SEED_HISTORY) if (how === 'panel') expect(hours >= first && (hours <= last || hours >= again) && hours <= 152).toBe(true);
  });
});
