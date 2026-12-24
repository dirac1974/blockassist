import { BN } from '@coral-xyz/anchor';
import { ComputeBudgetProgram, Keypair, PublicKey, Transaction, type Connection } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

const key = () => Keypair.generate().publicKey;
const NOBODY = PublicKey.default;

describe('releaseClaims', () => {
  it('a full record is released in transactions that fit, also together with the next claim', async () => {
    const accounts = new Map<string, { owner: PublicKey; data: Buffer }>();
    const connection = { getAccountInfo: async (address: PublicKey) => accounts.get(address.toBase58()) ?? null } as unknown as Connection;
    const client = new sdk.BlockAssistClient('localnet', connection);
    const { ids } = client;
    const put = async (address: PublicKey, name: string, fields: object) =>
      accounts.set(address.toBase58(), { owner: ids.jury, data: await sdk.compiledIdl('jury').coder.accounts.encode(name, fields) });

    // Twelve panels whose rides are over.
    const [reviewer, signer, feePayer] = [key(), key(), key()];
    const panels = Array.from({ length: 12 }, () => ({ address: key(), ride: key() }));
    for (const { address, ride } of panels) {
      await put(address, 'panel', {
        ...Object.fromEntries(['disputedAt', 'pool', 'beacon', 'redrawBeacon', 'claimDeadline', 'commitDeadline', 'openingDeadline'].map((f) => [f, new BN(1)])),
        ride, round: 0, payer: signer, invited: Array(10).fill(reviewer), claimed: Array(10).fill(true), fifthIsRider: false,
        reviewers: Array(5).fill(reviewer), commitments: Array(5).fill(Array(32).fill(0)), votes: Array(5).fill(255), bump: 255,
      });
    }
    const latest = panels.map(({ address }) => ({ panel: address, claimedAt: new BN(1), busyUntil: new BN(2) }));
    await put(sdk.claimsPda(ids, reviewer), 'claims', { reviewer, payer: signer, latest, bump: 255 });

    const batches = await client.releaseClaims({ signer, reviewer });
    expect(batches.flatMap((b) => b.instructions)).toEqual(panels.map(({ address, ride }) => sdk.releaseClaimIx(ids, { signer, reviewer, panel: address, ride })));
    const claim = sdk.claimSeatIx(ids, { ride: key(), disputedAt: 1n, round: 0, payer: signer, reviewer });
    for (const { instructions } of batches) {
      const tx = new Transaction({ feePayer, recentBlockhash: NOBODY.toBase58() });
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 1 }), ...instructions, claim);
      expect(() => tx.serialize({ requireAllSignatures: false })).not.toThrow(); // "Transaction too large"
    }
    expect(batches).toHaveLength(2);
  });
});
