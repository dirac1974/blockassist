import {
  BlockAssistClient,
  DEVNET_USDC_MINT,
  EscrowStatus,
  clusterConfig,
  compiledIdl,
  escrowPda,
  usdcAta,
  type ProgramName,
} from '@blockassist/sdk';
import { PublicKey, TransactionInstruction, type Connection } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { bytesToHex } from '../../lib/base58';
import { canonicalJson, sha256 } from '../../lib/hash';
import { accountInfo, escrowData, fill, newKey } from '../../test-support/chain-fixtures';
import { OrderActions, listingDetails, listingTermsHash, type FlowClient } from '../order-actions';
import type { TxSigner } from '../wallet-signer';

const me = newKey();
const marker = (n: number): TransactionInstruction => new TransactionInstruction({ programId: newKey(), keys: [], data: Buffer.from([n]) });

function recordingSigner(pk: PublicKey = me): TxSigner & { sent: TransactionInstruction[][] } {
  const sent: TransactionInstruction[][] = [];
  return {
    publicKey: pk,
    sent,
    signAndSend: vi.fn(async (ixs: TransactionInstruction[]) => {
      sent.push(ixs);
      return `sig${sent.length}`;
    }),
  };
}

// ---------------------------------------------------------------- SDK mocked: wiring of each action

function mockClient(): FlowClient & Record<string, ReturnType<typeof vi.fn>> {
  const flow = (extra: object = {}) => vi.fn(async () => ({ instructions: [marker(1), marker(2)], ...extra }));
  return {
    createListing: flow({ listingId: fill(7), listing: newKey() }),
    cancelListing: flow(),
    createAndFundEscrow: flow({ orderId: fill(5), escrow: newKey(), vault: newKey(), amount: 1n }),
    cancelPreProgress: flow(),
    acceptListing: flow(),
    markDelivered: flow(),
    acceptDelivery: flow(),
    disputeDelivery: flow(),
    openCase: flow({ case: newKey() }),
    submitEvidence: flow(),
    depositCollateral: flow({ collateral: newKey() }),
    withdrawCollateral: flow(),
  } as unknown as FlowClient & Record<string, ReturnType<typeof vi.fn>>;
}

describe('OrderActions with the SDK mocked', () => {
  const escrow = newKey();
  const E = escrow.toBase58();

  it('signs exactly the instructions each flow returns, as the signed-in wallet', async () => {
    const client = mockClient();
    const signer = recordingSigner();
    const a = new OrderActions(client, signer);
    const hash = new Uint8Array(32).fill(9);

    expect(await a.acceptOrder(E)).toBe('sig1');
    expect(client.acceptListing).toHaveBeenCalledWith({ assistant: me, escrow });
    await a.markDelivered(E, hash);
    expect(client.markDelivered).toHaveBeenCalledWith({ assistant: me, escrow, deliverableHash: hash });
    await a.acceptDelivery(E);
    expect(client.acceptDelivery).toHaveBeenCalledWith({ customer: me, escrow });
    await a.disputeDelivery(E);
    expect(client.disputeDelivery).toHaveBeenCalledWith({ disputer: me, escrow });
    await a.openCase(E);
    expect(client.openCase).toHaveBeenCalledWith({ opener: me, escrow, bondAmount: undefined });
    await a.submitEvidence(E, hash);
    expect(client.submitEvidence).toHaveBeenCalledWith({ submitter: me, escrow, evidenceHash: hash });
    await a.cancel(E);
    expect(client.cancelPreProgress).toHaveBeenCalledWith({ customer: me, escrow });
    await a.depositCollateral(5_000_000n);
    expect(client.depositCollateral).toHaveBeenCalledWith({ assistant: me, amount: 5_000_000n });
    await a.withdrawCollateral(1n);
    expect(client.withdrawCollateral).toHaveBeenCalledWith({ assistant: me, amount: 1n });

    expect(signer.sent).toHaveLength(9);
    for (const ixs of signer.sent) expect(ixs.map((i) => i.data[0])).toEqual([1, 2]);
  });

  it('createListing hashes the off-chain details into terms_hash and saves them before signing', async () => {
    const client = mockClient();
    const signer = recordingSigner();
    const order: string[] = [];
    vi.mocked(signer.signAndSend).mockImplementation(async () => {
      order.push('sign');
      return 'sig';
    });
    const input = { title: '  Airport pickup ', description: 'LAS T1', city: 'Las Vegas', priceUsdcBase: 25_000_000n };
    const r = await new OrderActions(client, signer).createListing(input, async (row) => {
      order.push('save');
      expect(row.details).toEqual({ v: 1, title: 'Airport pickup', description: 'LAS T1', city: 'Las Vegas', priceUsdcBase: '25000000' });
      expect(row.terms_hash).toBe(bytesToHex(sha256(canonicalJson(row.details))));
    });
    expect(order).toEqual(['save', 'sign']);
    expect(client.createListing).toHaveBeenCalledWith({
      lister: me,
      title: 'Airport pickup',
      termsHash: listingTermsHash(listingDetails(input)),
      priceUsdcBase: 25_000_000n,
    });
    expect(r.listingIdHex).toBe('07'.repeat(32));
  });

  it('placeOrder escrows the listing price with order_hash = sha256(details)', async () => {
    const client = mockClient();
    const lister = newKey();
    const saved: unknown[] = [];
    const listing = { pda: newKey().toBase58(), lister: lister.toBase58(), listingIdHex: '02'.repeat(32), termsHashHex: '04'.repeat(32), priceUsdcBase: 42_000_000n };
    const r = await new OrderActions(client, recordingSigner()).placeOrder(listing, ' gate B ', async (row) => {
      saved.push(row);
    });
    const call = vi.mocked(client.createAndFundEscrow).mock.calls[0][0];
    expect(call.customer).toBe(me);
    expect(call.lister.equals(lister)).toBe(true);
    expect(call.amount).toBe(42_000_000n);
    expect(bytesToHex(call.listingId)).toBe(listing.listingIdHex);
    expect(bytesToHex(call.termsHash)).toBe(listing.termsHashHex);
    const details = { v: 1, listing: listing.pda, notes: 'gate B' };
    expect(bytesToHex(call.orderHash)).toBe(bytesToHex(sha256(canonicalJson(details))));
    expect(saved).toEqual([{ order_id: '05'.repeat(32), order_hash: bytesToHex(call.orderHash), details }]);
    expect(r.orderIdHex).toBe('05'.repeat(32));
  });

  it('refuses bad input before anything is signed', async () => {
    const client = mockClient();
    const signer = recordingSigner();
    const a = new OrderActions(client, signer);
    await expect(a.createListing({ title: 'x', description: '', city: '', priceUsdcBase: 1n })).rejects.toThrow(/title/);
    await expect(a.createListing({ title: 'x'.repeat(81), description: '', city: '', priceUsdcBase: 1n })).rejects.toThrow(/title/);
    await expect(a.createListing({ title: 'Valid', description: '', city: '', priceUsdcBase: 0n })).rejects.toThrow(/price/);
    await expect(a.depositCollateral(0n)).rejects.toThrow();
    await expect(
      a.placeOrder({ pda: 'p', lister: me.toBase58(), listingIdHex: '00'.repeat(32), termsHashHex: '00'.repeat(32), priceUsdcBase: 1n }, ''),
    ).rejects.toThrow(/own listing/);
    expect(signer.sent).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- real SDK: the instructions themselves

const ids = clusterConfig('devnet').programIds;
const ixDisc = (program: ProgramName, name: string): number[] => {
  const ix = compiledIdl(program).idl.instructions.find((i) => i.name === name);
  if (!ix) throw new Error(name);
  return ix.discriminator;
};
const discOf = (ix: TransactionInstruction): number[] => [...ix.data.subarray(0, 8)];

function sdkWith(accounts: Map<string, ReturnType<typeof accountInfo>>): BlockAssistClient {
  const connection = {
    getAccountInfo: vi.fn(async (k: PublicKey) => accounts.get(k.toBase58()) ?? null),
  } as unknown as Connection;
  return new BlockAssistClient(clusterConfig('devnet'), connection);
}

describe('OrderActions with the real SDK builds the right instructions', () => {
  it('create listing -> marketplace.createListing signed by the lister', async () => {
    const signer = recordingSigner();
    await new OrderActions(sdkWith(new Map()), signer).createListing({ title: 'Dog walk', description: 'd', city: 'LV', priceUsdcBase: 15_000_000n });
    const [ix] = signer.sent[0];
    expect(ix.programId.equals(ids.marketplace)).toBe(true);
    expect(discOf(ix)).toEqual(ixDisc('marketplace', 'createListing'));
    expect(ix.keys.find((k) => k.isSigner)?.pubkey.equals(me)).toBe(true);
  });

  it('order -> escrow.initEscrow + escrow.fundEscrow from the customer ATA', async () => {
    const signer = recordingSigner();
    const lister = newKey();
    const r = await new OrderActions(sdkWith(new Map()), signer).placeOrder(
      { pda: newKey().toBase58(), lister: lister.toBase58(), listingIdHex: '02'.repeat(32), termsHashHex: '04'.repeat(32), priceUsdcBase: 20_000_000n },
      'n',
    );
    const [init, fund] = signer.sent[0];
    expect(discOf(init)).toEqual(ixDisc('escrow', 'initEscrow'));
    expect(discOf(fund)).toEqual(ixDisc('escrow', 'fundEscrow'));
    expect(r.escrow).toBe(escrowPda(ids, Buffer.from(r.orderIdHex, 'hex'), me).toBase58());
    expect(fund.keys.some((k) => k.pubkey.equals(usdcAta(DEVNET_USDC_MINT, me)))).toBe(true);
    // amount (u64 LE) sits after the 8-byte discriminator and four 32-byte ids/hashes
    expect(init.data.readBigUInt64LE(8 + 32 * 4)).toBe(20_000_000n);
  });

  it('accept order / mark delivered / accept delivery / dispute / cancel read the escrow and pick the instruction', async () => {
    const customer = newKey();
    const assistant = me;
    const escrow = newKey();
    const accounts = new Map<string, ReturnType<typeof accountInfo>>();
    const put = (status: EscrowStatus) =>
      accounts.set(
        escrow.toBase58(),
        accountInfo(ids.escrow, escrowData({ customer, assistant, expectedAssistant: assistant, usdcMint: DEVNET_USDC_MINT, amount: 20_000_000n, status })),
      );
    const E = escrow.toBase58();

    put(EscrowStatus.Funded);
    const s1 = recordingSigner(assistant);
    await new OrderActions(sdkWith(accounts), s1).acceptOrder(E);
    expect(discOf(s1.sent[0][1])).toEqual(ixDisc('escrow', 'acceptListing'));

    const s2 = recordingSigner(assistant);
    await new OrderActions(sdkWith(accounts), s2).markDelivered(E, new Uint8Array(32).fill(3));
    expect(discOf(s2.sent[0][0])).toEqual(ixDisc('escrow', 'markDelivered'));
    expect([...s2.sent[0][0].data.subarray(8, 40)]).toEqual(new Array(32).fill(3));

    put(EscrowStatus.AwaitingAcceptance);
    const s3 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s3).acceptDelivery(E);
    const acceptIx = s3.sent[0][1];
    expect(discOf(acceptIx)).toEqual(ixDisc('escrow', 'acceptDelivery'));
    expect(acceptIx.keys.some((k) => k.pubkey.equals(usdcAta(DEVNET_USDC_MINT, assistant)))).toBe(true);

    const s4 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s4).disputeDelivery(E);
    expect(discOf(s4.sent[0][0])).toEqual(ixDisc('escrow', 'disputeDelivery'));

    put(EscrowStatus.Funded);
    const s5 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s5).cancel(E);
    expect(discOf(s5.sent[0][1])).toEqual(ixDisc('escrow', 'cancelPreProgress'));
    put(EscrowStatus.Initialized);
    const s6 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s6).cancel(E);
    expect(discOf(s6.sent[0][1])).toEqual(ixDisc('escrow', 'cancelPreFund'));

    put(EscrowStatus.Disputed);
    const s7 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s7).openCase(E);
    expect(s7.sent[0][0].programId.equals(ids.dispute)).toBe(true);
    expect(discOf(s7.sent[0][0])).toEqual(ixDisc('dispute', 'openCase'));
    const s8 = recordingSigner(customer);
    await new OrderActions(sdkWith(accounts), s8).submitEvidence(E, new Uint8Array(32).fill(1));
    expect(discOf(s8.sent[0][0])).toEqual(ixDisc('dispute', 'submitEvidence'));
  });

  it('collateral deposit creates the collateral account on first use', async () => {
    const signer = recordingSigner();
    await new OrderActions(sdkWith(new Map()), signer).depositCollateral(10_000_000n);
    expect(signer.sent[0].map(discOf)).toEqual([ixDisc('collateral', 'initCollateral'), ixDisc('collateral', 'deposit')]);
    const s2 = recordingSigner();
    await new OrderActions(sdkWith(new Map()), s2).withdrawCollateral(1n);
    expect(discOf(s2.sent[0][1])).toEqual(ixDisc('collateral', 'withdraw'));
  });
});
