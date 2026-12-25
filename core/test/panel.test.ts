import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { RULES, drawPanel, eligible, ineligibleReasons, seatPanel, tally } from '../src';
import type { IneligibleReason, Invite, PanelCase, PoolMember, VoteChoice } from '../src';
import { member, poolOf } from './helpers';

const CASE: PanelCase = { caseId: 'case-1', riderId: 'rose', driverId: 'sam', round: 0, earlier: [] };
const draw = (pool: PoolMember[], more: Partial<PanelCase> = {}, seed = 'beacon'): Invite[] => {
  const result = drawPanel({ ...CASE, ...more, seed, pool });
  if (!result.ok) throw new Error(result.reason);
  return result.invites;
};
const ids = (invites: Invite[]): string[] => invites.map((i) => i.reviewerId);

describe('who may review', () => {
  it.each<[IneligibleReason, Partial<PoolMember>]>([
    ['party', { id: 'rose' }], ['party', { id: 'sam' }], ['linked', { linkedTo: ['x', 'sam'] }], ['already_on_case', { id: 'before' }],
    ['staff', { staff: true }], ['resting', { resting: true }],
    ['account_too_new', { accountAgeDays: 13 }], ['too_few_rides', { completedRides: 2 }], ['too_few_partners', { distinctPartners: 2 }],
    ['too_many_open_seats', { openSeats: 2 }], ['too_many_recent_seats', { seatsLast30Days: 4 }],
  ])('not: %s', (reason, more) => expect(ineligibleReasons(member('m', more), { ...CASE, earlier: ['before'] })).toEqual([reason]));

  it('accepts someone exactly at every limit', () => {
    const edge = member('m', { accountAgeDays: 14, completedRides: 3, distinctPartners: 3, openSeats: 1, seatsLast30Days: 3, linkedTo: ['x'] });
    expect(eligible(edge, CASE)).toBe(true);
  });
  it('gives every reason at once', () => expect(ineligibleReasons(member('sam', { staff: true, resting: true }), CASE)).toEqual(['party', 'staff', 'resting']));
});

describe('the draw', () => {
  it('invites five riders and five drivers, in draw order', () => {
    const invites = draw(poolOf(20, 10));
    expect(invites.filter((i) => i.role === 'rider')).toHaveLength(5);
    expect(invites.filter((i) => i.role === 'driver')).toHaveLength(5);
    expect(invites.map((i) => i.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it('fills up from the other side when one is too small', () => {
    const invites = draw(poolOf(20, 2));
    expect(invites).toHaveLength(10);
    expect(invites.filter((i) => i.role === 'driver')).toHaveLength(2);
  });
  it('needs fifteen eligible people', () => {
    const pool = [...poolOf(9, 5), member('x', { staff: true })];
    expect(drawPanel({ ...CASE, seed: 's', pool })).toEqual({ ok: false, reason: 'pool_too_small', eligibleCount: 14, neededCount: 15 });
    expect(draw(poolOf(10, 5))).toHaveLength(10);
  });
  it('is the documented hash order', () => {
    // sha256("beacon|case-1|0|<id>") sorted with Python's hashlib, first five of each role.
    expect(ids(draw(poolOf(10, 5)))).toEqual(['r6', 'r5', 'd2', 'r4', 'd0', 'd3', 'r2', 'r8', 'd4', 'd1']);
  });
  it('depends on the seed, the case and the round, not on the order of the pool', () => {
    const pool = poolOf(40, 20);
    const base = ids(draw(pool));
    expect(ids(draw([...pool].reverse()))).toEqual(base);
    expect(ids(draw(pool, {}, 'other'))).not.toEqual(base);
    expect(ids(draw(pool, { caseId: 'case-2' }))).not.toEqual(base);
    expect(ids(draw(pool, { round: 1 }))).not.toEqual(base);
  });
  it('refuses a pool with the same person twice', () => expect(() => draw([...poolOf(20, 10), member('r0')])).toThrow());
  it('gives everyone about the same chance', () => {
    const pool = poolOf(20, 20);
    const count = new Map<string, number>();
    for (let i = 0; i < 4000; i++) for (const id of ids(draw(pool, {}, `seed-${i}`))) count.set(id, (count.get(id) ?? 0) + 1);
    // Each person expects 1000 invites, standard deviation 27.4; five of them either way.
    for (const m of pool) expect(Math.abs((count.get(m.id) ?? 0) - 1000)).toBeLessThan(137);
  });

  const person = fc.record({
    role: fc.constantFrom('rider' as const, 'driver' as const), accountAgeDays: fc.integer({ min: 10, max: 60 }), completedRides: fc.integer({ min: 2, max: 20 }),
    distinctPartners: fc.integer({ min: 2, max: 9 }), openSeats: fc.integer({ min: 0, max: 2 }), seatsLast30Days: fc.integer({ min: 0, max: 4 }),
    resting: fc.boolean(), staff: fc.boolean(), linkedTo: fc.subarray(['rose', 'sam', 'p1', 'p2']),
  }).chain((r) => fc.boolean().map((plain) => (plain ? { ...r, ...member(''), role: r.role } : r)));
  it('never seats a party, a linked, an unfit or a repeated person, in either round', () => {
    let drawn = 0;
    fc.assert(fc.property(fc.array(person, { minLength: 40, maxLength: 90 }), fc.string(), fc.subarray(['p3', 'p4', 'p5', 'p6']), fc.array(fc.array(fc.boolean(), { minLength: 10, maxLength: 10 }), { minLength: 2, maxLength: 2 }), (people, seed, partyLinks, yes) => {
      const pool: PoolMember[] = [...people.map((p, i) => ({ ...p, id: `p${i}` })), member('rose', { linkedTo: partyLinks }), member('sam', { role: 'driver' })];
      const byId = new Map(pool.map((m) => [m.id, m]));
      const seen: string[] = [];
      for (const round of [0, 1]) {
        const target = { ...CASE, round, earlier: [...seen] };
        const result = drawPanel({ ...target, seed, pool });
        expect(drawPanel({ ...target, seed, pool })).toEqual(result);
        if (!result.ok) return;
        drawn++;
        const seated = seatPanel(result.invites, result.invites.filter((_, i) => yes[round]![i]).map((i) => i.reviewerId));
        expect(seated.length).toBeLessThanOrEqual(5);
        for (const id of [...ids(result.invites), ...seated]) {
          expect(ineligibleReasons(byId.get(id)!, target)).toEqual([]);
          expect(partyLinks).not.toContain(id);
          expect(seen).not.toContain(id);
        }
        expect(new Set(seated).size).toBe(seated.length);
        seen.push(...ids(result.invites));
      }
    }), { numRuns: 500 });
    expect(drawn).toBeGreaterThan(300);
  });
});

describe('the seats', () => {
  const invites: Invite[] = ['rider', 'rider', 'rider', 'rider', 'rider', 'driver', 'driver', 'driver', 'driver', 'driver']
    .map((role, order) => ({ reviewerId: `${role[0]}${order}`, role: role as 'rider' | 'driver', order }));
  it('are two riders, two drivers and the next one drawn', () => expect(seatPanel(invites, ids(invites))).toEqual(['r0', 'r1', 'r2', 'd5', 'd6']));
  it('do not depend on who answered first', () => expect(seatPanel(invites, ids(invites).reverse())).toEqual(seatPanel(invites, ids(invites))));
  it('skip people who did not accept, and people nobody invited', () => {
    expect(seatPanel(invites, ['stranger', 'd9', 'r3', 'd7', 'r1', 'd8'])).toEqual(['r1', 'r3', 'd7', 'd8', 'd9']);
  });
  it('go to the other role when too few of one accept', () => {
    expect(seatPanel(invites, ['r0', 'r1', 'r2', 'r3', 'd9'])).toEqual(['r0', 'r1', 'r2', 'r3', 'd9']);
    expect(seatPanel(invites, ['r0', 'd9'])).toEqual(['r0', 'd9']);
  });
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
