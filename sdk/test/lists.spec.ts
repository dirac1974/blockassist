import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

const read = (...path: string[]) => JSON.parse(readFileSync(join(__dirname, '..', '..', ...path), 'utf8'));
const sha256 = (bytes: Uint8Array): Uint8Array => Uint8Array.from(createHash('sha256').update(bytes).digest());
const keys = (numbers: number[]) => numbers.map((n) => new PublicKey(new Uint8Array(32).fill(n)));
const range = (from: number, to: number) => keys(Array.from({ length: to - from }, (_, i) => from + i));

function pool(epoch: bigint, riders: PublicKey[], drivers: PublicKey[], postedAt: bigint | null): sdk.PoolAccount {
  const [payer, operator] = keys([1, 2]);
  const hashes = { eligibility: new Uint8Array(32).fill(5), content: new Uint8Array(32).fill(6) };
  return { epoch, payer, riders, drivers, keptRiders: 0, keptDrivers: 0, operator, ...hashes, postedAt, bump: 255 };
}

describe('lists of reviewers', () => {
  // The program's tests read the same two files.
  it('the approver signs for what the program expects', () => {
    const vector = read('contracts', 'programs', 'jury', 'src', 'pool-vector.json');
    const lists = { epoch: BigInt(vector.epoch), riders: keys(vector.riders), drivers: keys(vector.drivers) };
    const bytes = sdk.poolContentBytes({ ...lists, eligibility: new Uint8Array(32).fill(vector.eligibility) });
    expect(Buffer.from(sha256(bytes)).toString('hex')).toBe(vector.content);
    expect(() => sdk.poolContentBytes({ ...lists, eligibility: new Uint8Array(31) })).toThrow(/32 bytes/);
  });

  it('at most a tenth joins and a tenth leaves', () => {
    const { slowChanges } = read('core', 'rules', 'draw-vectors.json');
    expect(slowChanges.length).toBeGreaterThan(0);
    for (const c of slowChanges) expect(sdk.isSlowChange(c.before, c.after, c.kept), JSON.stringify(c)).toBe(c.ok);
  });

  it('a review names who joined and who left, and says from when the lists can take effect', () => {
    const before = pool(3n, range(10, 30), range(40, 60), 1_000n);
    // One rider moves to the drivers, two riders come, and three drivers leave.
    const draft = pool(4n, [...range(11, 30), ...keys([90, 91])], [...keys([10]), ...range(43, 60)], null);
    const review = sdk.reviewPool(sha256, draft, before);
    expect(review.riders).toEqual({ joined: keys([90, 91]), left: keys([10]), slowEnough: true });
    expect(review.drivers).toEqual({ joined: keys([10]), left: keys([40, 41, 42]), slowEnough: false });
    expect(review.notBefore).toBe(1_000n + 604_800n);
    // Worked out from the people, whatever the account says.
    expect(review.content).toEqual(sha256(sdk.poolContentBytes({ ...draft, eligibility: draft.eligibility! })));
    expect(review.content).not.toEqual(draft.content);

    expect(() => sdk.reviewPool(sha256, draft, { ...before, epoch: 2n })).toThrow(/right before/);
    expect(() => sdk.reviewPool(sha256, draft, null)).toThrow(/right before/);
    expect(() => sdk.reviewPool(sha256, { ...draft, eligibility: null }, before)).toThrow(/not submitted/);
    const first = sdk.reviewPool(sha256, { ...draft, epoch: 0n }, null);
    expect([first.notBefore, first.riders.slowEnough, first.riders.joined.length]).toEqual([0n, true, 21]);
  });
});
