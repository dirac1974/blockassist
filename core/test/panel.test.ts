import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import drawVectors from '../rules/draw-vectors.json';
import {
  INVITES_PER_LIST, RULES, canDraw, drawFifthSeat, drawFromList, drawPanel, drawSeed, isFairNumber, keyOf, listsOf,
  reasonsNotListed, reasonsToMiss, seatOrder, seatPanel, tally,
} from '../src';
import type { CannotSayYes, Draw, DrawInput, NotListed, PanelLists, PoolMember, VoteChoice } from '../src';
import { T0, member, poolOf } from './helpers';

const RIDE = { ride: keyOf('case-1'), disputedAt: T0, round: 0 };
const BARRED = ['rose', 'sam'];
type Drawn = Extract<Draw, { ok: true }>;
const draw = (pool: PoolMember[], more: Partial<DrawInput> = {}, chance = 'chance'): Drawn => {
  const result = drawPanel({ ...RIDE, randomness: keyOf(chance), lists: listsOf(pool), barred: BARRED, ...more });
  if (!result.ok) throw new Error(result.reason);
  return result;
};
const ids = ({ invites }: Drawn): string[] => invites.map((i) => i.reviewerId);

describe('draw-vectors.json, shared with the on-chain program', () => {
  const bytes = (hex: string): Uint8Array => Uint8Array.from(hex.match(/../g)!, (two) => parseInt(two, 16));

  it('has the limits of ride-rules.json', () => {
    const { firstDrawAfter, redrawAfter, minList } = RULES.panel;
    expect(drawVectors.limits).toMatchObject({ firstDrawAfter, redrawAfter, minList, invitesPerList: INVITES_PER_LIST });
    expect(firstDrawAfter).toBeGreaterThan(RULES.clocks.agreeWindow);
  });
  it.each(drawVectors.accept)('$x of $n', ({ x, n, ok }) => expect(isFairNumber(BigInt(x), n)).toBe(ok));
  it.each(drawVectors.draws)('$riders riders and $drivers drivers, round $panelRound', (v) => {
    const seed = drawSeed({ randomness: bytes(v.beaconRandomness), ride: bytes(v.ride), disputedAt: v.disputedAt * 1000 + 999, round: v.panelRound });
    expect(seed).toEqual(bytes(v.seed));
    expect(drawFromList(seed, 'rider', v.riders, (i) => (v.barredRiders as number[]).includes(i))).toEqual(v.riderPicks);
    expect(drawFromList(seed, 'driver', v.drivers, (i) => (v.barredDrivers as number[]).includes(i))).toEqual(v.driverPicks);
    expect(drawFifthSeat(seed, v.riders, v.drivers)).toBe(v.fifthSide);
  });
  it.each(drawVectors.seats)('seats for $claimed, fifth: $fifthSide', (v) => {
    const saidYes = Array.from({ length: 10 }, (_, place) => (v.claimed as number[]).includes(place));
    expect(seatOrder(saidYes, v.fifthSide as 'rider' | 'driver')).toEqual(v.seats);
  });
  it('gives a whole panel the people at those places', () => {
    const v = drawVectors.draws[1]!;
    const name = (side: string) => (i: number) => `${side}${String(i).padStart(2, '0')}`;
    const lists = { riders: Array.from({ length: v.riders }, (_, i) => name('r')(i)), drivers: Array.from({ length: v.drivers }, (_, i) => name('d')(i)) };
    const result = drawPanel({
      randomness: bytes(v.beaconRandomness), ride: bytes(v.ride), disputedAt: v.disputedAt * 1000, round: v.panelRound,
      lists, barred: [...v.barredRiders.map(name('r')), ...v.barredDrivers.map(name('d'))],
    }) as Drawn;
    expect(ids(result)).toEqual([...v.riderPicks.map(name('r')), ...v.driverPicks.map(name('d'))]);
    expect(result).toMatchObject({ ok: true, fifthSeat: v.fifthSide });
  });
});

describe('who is on the lists', () => {
  it.each<[NotListed, Partial<PoolMember>]>([
    ['identity_not_checked', { identityChecked: false }], ['account_too_new', { accountAgeDays: 29 }], ['too_few_rides', { completedRides: 4 }],
  ])('not: %s', (reason, more) => {
    expect(reasonsNotListed(member('m', more))).toEqual([reason]);
    expect(listsOf([member('m', more)])).toEqual({ riders: [], drivers: [] });
  });
  it('is everybody else, sorted, and on both lists if they ride and drive', () => {
    const edge = member('b', { accountAgeDays: 30, completedRides: 5 });
    const both = member('a', { roles: ['rider', 'driver'], staff: true, resting: true, openSeats: 6 });
    expect(listsOf([edge, member('c', { roles: ['driver'] }), both, edge])).toEqual({ riders: ['a', 'b'], drivers: ['a', 'c'] });
  });
  it('is enough with twenty on each', () => {
    expect(canDraw(listsOf(poolOf(20, 20)))).toBe(true);
    for (const [riders, drivers] of [[19, 60], [60, 19], [0, 0]] as const) {
      const lists = listsOf(poolOf(riders, drivers));
      expect(canDraw(lists)).toBe(false);
      expect(drawPanel({ ...RIDE, randomness: keyOf('x'), lists, barred: [] })).toEqual({ ok: false, reason: 'lists_too_short' });
    }
  });
});

describe('who can say yes', () => {
  it.each<[CannotSayYes, Partial<PoolMember>]>([
    ['staff', { staff: true }], ['resting', { resting: true }], ['too_many_open_seats', { openSeats: 6 }], ['too_many_unsettled_seats', { seatsLast30Days: 12 }],
  ])('not: %s', (reason, more) => expect(reasonsToMiss(member('m', more))).toEqual([reason]));
  it('somebody just below every limit', () => expect(reasonsToMiss(member('m', { openSeats: 5, seatsLast30Days: 11 }))).toEqual([]));
});

describe('the draw', () => {
  it('asks five riders and five drivers', () => {
    const { invites } = draw(poolOf(30, 20));
    expect(invites.map((i) => i.place)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const { reviewerId, side, place } of invites) expect([reviewerId[0], place < 5]).toEqual([side[0], side === 'rider']);
  });
  it('depends on the random bytes, the ride, the time of the report and the round, not on the order of the pool', () => {
    const pool = poolOf(40, 20);
    const base = ids(draw(pool));
    expect(ids(draw([...pool].reverse()))).toEqual(base);
    expect(ids(draw(pool, {}, 'other'))).not.toEqual(base);
    for (const more of [{ ride: keyOf('case-2') }, { disputedAt: T0 + 1000 }, { round: 1 }]) expect(ids(draw(pool, more))).not.toEqual(base);
  });
  it('asks somebody on both lists once', () => {
    const pool = Array.from({ length: 24 }, (_, i) => member(`p${i}`, { roles: ['rider', 'driver'] }));
    for (let i = 0; i < 200; i++) expect(new Set(ids(draw(pool, {}, `c${i}`))).size).toBe(10);
  });
  it('does not look at who can say yes', () => {
    const pool = poolOf(20, 20);
    expect(ids(draw(pool.map((m) => ({ ...m, openSeats: 2, resting: true }))))).toEqual(ids(draw(pool)));
  });
  it('asks fewer when too few are left, and keeps the places of the drivers', () => {
    const pool = poolOf(20, 20);
    const few = draw(pool, { barred: pool.slice(0, 17).map((m) => m.id) });
    expect(few.invites.map((i) => i.place)).toEqual([0, 1, 2, 5, 6, 7, 8, 9]);
    expect(seatPanel(few, ids(few))).toHaveLength(5);
  });
  it('refuses lists that are not sorted or have somebody twice, and random bytes or a ride of another length', () => {
    const lists: PanelLists = listsOf(poolOf(20, 20));
    const input = { ...RIDE, randomness: keyOf('x'), lists, barred: [] };
    expect(() => drawPanel({ ...input, lists: { ...lists, riders: [...lists.riders].reverse() } })).toThrow('sorted');
    expect(() => drawPanel({ ...input, lists: { ...lists, drivers: [lists.drivers[0]!, ...lists.drivers] } })).toThrow('once');
    expect(() => drawPanel({ ...input, randomness: new Uint8Array(31) })).toThrow(RangeError);
    expect(() => drawPanel({ ...input, ride: new Uint8Array(33) })).toThrow(RangeError);
  });
  it('gives everyone about the same chance', () => {
    const pool = poolOf(20, 20);
    const count = new Map<string, number>();
    for (let i = 0; i < 4000; i++) for (const id of ids(draw(pool, {}, `c${i}`))) count.set(id, (count.get(id) ?? 0) + 1);
    // Each person expects 1000 invites, standard deviation 27.4; five of them either way.
    for (const m of pool) expect(Math.abs((count.get(m.id) ?? 0) - 1000)).toBeLessThan(137);
  }, 60_000);

  const person = fc.record({
    roles: fc.constantFrom<PoolMember['roles']>(['rider'], ['driver'], ['rider', 'driver']), identityChecked: fc.boolean(),
    accountAgeDays: fc.integer({ min: 28, max: 40 }), completedRides: fc.integer({ min: 4, max: 20 }),
  }).chain((r) => fc.boolean().map((plain) => member('', plain ? { roles: r.roles } : r)));
  it('never asks a side of the ride, somebody not listed, or anybody twice, in either round', () => {
    let drawn = 0;
    const answers = fc.array(fc.array(fc.boolean(), { minLength: 10, maxLength: 10 }), { minLength: 2, maxLength: 2 });
    fc.assert(fc.property(fc.array(person, { minLength: 60, maxLength: 110 }), fc.string(), answers, (people, chance, yes) => {
      const pool: PoolMember[] = [...people.map((p, i) => ({ ...p, id: `p${i}` })), member('rose'), member('sam', { roles: ['rider', 'driver'] })];
      const lists = listsOf(pool);
      const seen: string[] = [];
      for (const round of [0, 1]) {
        const input: DrawInput = { ...RIDE, round, randomness: keyOf(chance), lists, barred: [...BARRED, ...seen] };
        const result = drawPanel(input);
        expect(drawPanel(input)).toEqual(result);
        if (!result.ok) return;
        drawn++;
        const said = result.invites.filter((_, i) => yes[round]![i]).map((i) => i.reviewerId);
        const seated = seatPanel(result, said);
        expect(seated).toHaveLength(Math.min(5, said.length));
        expect(new Set(seated).size).toBe(seated.length);
        for (const id of seated) expect(said).toContain(id);
        for (const { reviewerId, side } of result.invites) {
          expect(side === 'rider' ? lists.riders : lists.drivers).toContain(reviewerId);
          expect([...BARRED, ...seen]).not.toContain(reviewerId);
        }
        expect(new Set(ids(result)).size).toBe(result.invites.length);
        seen.push(...ids(result));
      }
    }), { numRuns: 300 });
    expect(drawn).toBeGreaterThan(200);
  }, 60_000);
});

describe('the seats', () => {
  const asked = draw(poolOf(20, 20));
  const all = ids(asked);
  it('do not depend on who answered first', () => expect(seatPanel(asked, [...all].reverse())).toEqual(seatPanel(asked, all)));
  it('are two riders, two drivers and one more', () => {
    expect(seatPanel({ ...asked, fifthSeat: 'rider' }, all)).toEqual([0, 1, 5, 6, 2].map((i) => all[i]));
    expect(seatPanel({ ...asked, fifthSeat: 'driver' }, all)).toEqual([0, 1, 5, 6, 7].map((i) => all[i]));
  });
  it('skip people nobody asked', () => expect(seatPanel(asked, ['stranger', all[9]!, all[3]!])).toEqual([all[3], all[9]]));
});

describe('the tally', () => {
  const choices = RULES.panel.choicesBps as VoteChoice[];
  const answer = fc.constantFrom<VoteChoice>(...choices, 'cannot_tell');
  const ballot = fc.array(answer, { maxLength: 5 });
  const bpsOf = (votes: VoteChoice[]): number | null => { const t = tally(votes); return t.ok ? t.bps : null; };

  it('does not depend on the order of the votes', () => {
    fc.assert(fc.property(ballot.chain((b) => fc.tuple(fc.constant(b), fc.shuffledSubarray(b, { minLength: b.length }))), ([a, b]) => {
      expect(tally(a)).toEqual(tally(b));
    }));
  });
  it('never goes down when one vote goes up (every ballot of 3, 4 and 5)', () => {
    const ballots = (n: number): VoteChoice[][] => (n === 0 ? [[]] : ballots(n - 1).flatMap((b) => choices.map((c) => [...b, c])));
    let checked = 0;
    for (const n of [3, 4, 5]) for (const b of ballots(n)) for (let i = 0; i < n; i++) {
      const at = choices.indexOf(b[i]!);
      if (at === choices.length - 1) continue;
      const raised = b.map((v, j) => (j === i ? choices[at + 1]! : v));
      if (bpsOf(raised)! < bpsOf(b)!) throw new Error(`${b} -> ${raised}`);
      checked++;
    }
    expect(checked).toBe(300 + 2000 + 12500);
  });
  it('a minority cannot push it outside what the others chose', () => {
    fc.assert(fc.property(fc.array(fc.constantFrom(...choices), { minLength: 2, maxLength: 4 }), fc.array(fc.constantFrom(...choices), { maxLength: 2 }), (honest, crew) => {
      fc.pre(crew.length < honest.length && honest.length + crew.length >= 3 && honest.length + crew.length <= 5);
      const result = bpsOf([...crew, ...honest])!;
      const range = (honest as number[]).slice().sort((a, b) => a - b);
      expect(result).toBeGreaterThanOrEqual(range[0]!);
      expect(result).toBeLessThanOrEqual(range.at(-1)!);
    }), { numRuns: 2000 });
  });
  it('ignores "cannot tell", which cannot make a quorum', () => {
    fc.assert(fc.property(ballot, (b) => {
      const usable = b.filter((v) => v !== 'cannot_tell');
      expect(tally(b)).toEqual(tally(usable));
      expect(tally(b).ok).toBe(usable.length >= 3);
    }));
  });
});
