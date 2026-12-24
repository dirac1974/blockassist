// The lists that reviewers are drawn from: what the approver signs for, and what changed since the
// lists posted before. The same as contracts/programs/jury/src/pools.rs.
//
// The program checks how much a list changes and that two people signed. It cannot check who is in it:
// operator and approver vouch for that. Read the people who joined before you approve them.

import type { PublicKey } from '@solana/web3.js';
import type { PoolAccount } from './accounts.js';
import { join, littleEndian, text } from './bytes.js';
import { BETWEEN_POSTINGS_SECS, POOL_DOMAIN } from './constants.js';
import type { Sha256 } from './draw.js';
import { assertBytes32, type Bytes32 } from './pda.js';

// Whether one list changed slowly enough. kept: how many people are in it before and after.
export function isSlowChange(before: number, after: number, kept: number): boolean {
  const most = Math.floor(before / 10);
  return after - kept <= most && before - kept <= most;
}

// SHA-256 over these bytes is what the approver signs for. eligibility: SHA-256 of the published
// statement of who may be a reviewer. Both lists sorted, as the account holds them.
export function poolContentBytes(p: {
  epoch: bigint;
  riders: readonly PublicKey[];
  drivers: readonly PublicKey[];
  eligibility: Bytes32;
}): Uint8Array {
  return join(
    text(POOL_DOMAIN),
    littleEndian(8, p.epoch),
    littleEndian(4, BigInt(p.riders.length)),
    littleEndian(4, BigInt(p.drivers.length)),
    assertBytes32(p.eligibility, 'eligibility'),
    ...[...p.riders, ...p.drivers].map((key) => key.toBytes()),
  );
}

export interface ListChange {
  joined: PublicKey[];
  left: PublicKey[];
  // False: the program refuses the lists.
  slowEnough: boolean;
}

export interface PoolReview {
  draft: PoolAccount;
  // null only for the very first lists. Nothing limits those.
  previous: PoolAccount | null;
  riders: ListChange;
  drivers: ListChange;
  // For approvePoolIx. Worked out from the people listed here, not taken from the account.
  content: Uint8Array;
  // The program refuses an approval before this time (unix seconds).
  notBefore: bigint;
}

function changeOf(before: readonly PublicKey[], after: readonly PublicKey[], first: boolean): ListChange {
  const without = (keys: readonly PublicKey[], others: readonly PublicKey[]) => {
    const known = new Set(others.map(String));
    return keys.filter((key) => !known.has(String(key)));
  };
  const joined = without(after, before);
  const slowEnough = first || isSlowChange(before.length, after.length, after.length - joined.length);
  return { joined, left: without(before, after), slowEnough };
}

export function reviewPool(sha256: Sha256, draft: PoolAccount, previous: PoolAccount | null): PoolReview {
  if (!draft.eligibility) throw new Error('the operator has not submitted these lists yet');
  if ((previous?.epoch ?? -1n) !== draft.epoch - 1n) throw new Error('compare with the lists posted right before');
  const change = (list: 'riders' | 'drivers') => changeOf(previous?.[list] ?? [], draft[list], previous === null);
  return {
    draft,
    previous,
    riders: change('riders'),
    drivers: change('drivers'),
    content: sha256(poolContentBytes({ ...draft, eligibility: draft.eligibility })),
    notBefore: previous?.postedAt ? previous.postedAt + BETWEEN_POSTINGS_SECS : 0n,
  };
}
