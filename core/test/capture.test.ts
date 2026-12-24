import { describe, expect, it } from 'vitest';
import { drawPanel, keyOf, listsOf, seatPanel, tally } from '../src';
import type { VoteChoice } from '../src';
import { T0, poolOf } from './helpers';

// How often a crew that works together decides a panel. The crew always says yes and votes; the others say yes in 60%
// and vote in 90% of cases. "Decides" = more than half of the votes, on panels that reach a quorum. It uses the real
// draw, seats and quorum, not a copy of them. The first three rows are the table of docs/architecture/jury.md §1.
// For figures to quote, raise TRIALS to 40_000 (some minutes); 3_000 is enough to notice a change.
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

/** `share` of the riders and of the drivers are in the crew. The draw is random, so the first ones are as good as any. */
function simulate(riders: number, drivers: number, share: number, seed: number): { captured: number; noQuorum: number } {
  const next = random(seed);
  const lists = listsOf(poolOf(riders, drivers));
  const inCrew = (id: string): boolean => Number(id.slice(1)) < Math.round(share * (id.startsWith('r') ? riders : drivers));
  let captured = 0;
  let decided = 0;
  for (let trial = 0; trial < TRIALS; trial++) {
    const draw = drawPanel({ randomness: keyOf(`${seed} ${trial}`), ride: keyOf('ride'), disputedAt: T0, round: 0, lists, barred: [] });
    if (!draw.ok) throw new Error(draw.reason);
    const saidYes = draw.invites.map((i) => i.reviewerId).filter((id) => inCrew(id) || next() < ACCEPT);
    const voters = seatPanel(draw, saidYes).filter((id) => inCrew(id) || next() < VOTE);
    const votes = voters.map((id): VoteChoice => (inCrew(id) ? 10000 : 0));
    const result = tally(votes);
    if (!result.ok) continue;
    decided++;
    if (result.bps > 5000) captured++;
  }
  return { captured: captured / decided, noQuorum: 1 - decided / TRIALS };
}

describe('how often a crew decides a five-seat panel', () => {
  // [riders, drivers, the crew's share of each list, how often it decides in %]
  const table = [[60, 60, 1 / 3, 42], [60, 60, 1 / 2, 74], [60, 60, 2 / 3, 92], [20, 20, 0.1, 2.3], [20, 20, 0.2, 15.4], [100, 50, 0.2, 16.2]] as const;
  it.each(table)('%i riders, %i drivers, a share of %f', (riders, drivers, share, expected) => {
    const { captured, noQuorum } = simulate(riders, drivers, share, 1);
    const pct = (x: number): number => Math.round(x * 10_000) / 100;
    console.log(`${riders} + ${drivers}, crew ${pct(share)}%: decides ${pct(captured)}%, no quorum ${pct(noQuorum)}%`);
    const margin = 4 * Math.sqrt((expected * (100 - expected)) / TRIALS) + 1; // four standard errors, and the rounding
    expect(Math.abs(captured * 100 - expected)).toBeLessThan(margin);
  }, 60_000);
});
