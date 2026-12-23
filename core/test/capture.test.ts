import { describe, expect, it } from 'vitest';
import { drawPanel, seatPanel, tally } from '../src';
import type { PoolMember, VoteChoice } from '../src';
import { member } from './helpers';

// How often a crew that works together decides a panel. Same model as docs/rides/debate/3-governance.md: a third of
// the pool drives, the crew always accepts and votes, others accept 60% and vote 90%. "Decides" = more than half of
// the votes cast, on panels that reach quorum. It uses the real draw, seating and quorum, not a copy of them.
// For figures to quote, raise TRIALS to 40_000 (about a minute); 3_000 is enough to notice a change.
const TRIALS = 3_000;
declare const console: { log(text: string): void };
const [ACCEPT, VOTE] = [0.6, 0.9];

/** mulberry32: small, seeded, good enough for a simulation. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function choose(n: number, k: number): number {
  let ways = 1;
  for (let i = 0; i < k; i++) ways = (ways * (n - i)) / (i + 1);
  return ways;
}

/** The chance that at least 3 of 5 random people are in the crew, when everyone answers. */
const ideal = (pool: number, crew: number): number =>
  [3, 4, 5].reduce((sum, k) => sum + choose(crew, k) * choose(pool - crew, 5 - k), 0) / choose(pool, 5);

function simulate(size: number, crewSize: number, crewDrives: boolean, seed: number): { captured: number; noQuorum: number } {
  const next = random(seed);
  const drivers = Math.round(size / 3);
  const pool: PoolMember[] = Array.from({ length: size }, (_, i) => member(`m${i}`, { role: i < drivers ? 'driver' : 'rider' }));
  let captured = 0;
  let decided = 0;
  for (let trial = 0; trial < TRIALS; trial++) {
    // The draw is random, so a crew of the first ids is as good as any other; a mixed crew takes random ids.
    const crew = new Set<number>();
    while (crew.size < crewSize) crew.add(crewDrives ? crew.size : Math.floor(next() * size));
    const inCrew = (id: string): boolean => crew.has(Number(id.slice(1)));
    const draw = drawPanel({ seed: String(seed), caseId: String(trial), riderId: 'rose', driverId: 'sam', round: 0, earlier: [], pool });
    if (!draw.ok) throw new Error(draw.reason);
    const accepted = draw.invites.map((i) => i.reviewerId).filter((id) => inCrew(id) || next() < ACCEPT);
    const voters = seatPanel(draw.invites, accepted).filter((id) => inCrew(id) || next() < VOTE);
    const votes = voters.map((id): VoteChoice => (inCrew(id) ? 10000 : 0));
    const result = tally(votes);
    if (!result.ok) continue;
    decided++;
    if (result.bps > 5000) captured++;
  }
  return { captured: captured / decided, noQuorum: 1 - decided / TRIALS };
}

describe('how often a crew decides a five-seat panel', () => {
  // [pool, crew, paper ideal %, paper realistic % from, to]
  const table = [[30, 3, 0.25, 1.7, 2.8], [30, 6, 4.1, 14, 20], [60, 6, 0.54, 2.5, 3.8], [150, 30, 5.5, 16, 21]] as const;
  it.each(table)('pool %i, crew %i', (size, crew, paperIdeal, from, to) => {
    const mixed = simulate(size, crew, false, 1);
    const allDrivers = simulate(size, crew, true, 2);
    const pct = (x: number): number => Math.round(x * 10_000) / 100;
    console.log(`pool ${size}, crew ${crew}: ideal ${pct(ideal(size, crew))}%, mixed ${pct(mixed.captured)}%, all drivers ${pct(allDrivers.captured)}%, no quorum ${pct(mixed.noQuorum)}% / ${pct(allDrivers.noQuorum)}%`);
    expect(Math.abs(ideal(size, crew) * 100 - paperIdeal)).toBeLessThan(0.06);
    // Four standard errors around the paper's range, which came from a simulation too.
    const margin = (p: number): number => 4 * Math.sqrt((p * (100 - p)) / TRIALS) + 0.5;
    expect(mixed.captured * 100).toBeGreaterThan(from - margin(from));
    expect(mixed.captured * 100).toBeLessThan(to + margin(to));
    expect(allDrivers.captured * 100).toBeGreaterThan(from - margin(from));
    expect(allDrivers.captured * 100).toBeLessThan(to + margin(to));
  }, 60_000);
});
