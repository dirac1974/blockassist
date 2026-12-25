// @vitest-environment node
import { BlockAssistClient, createUsdcAtaIx, ruleIx, type CaseAccount } from '@blockassist/sdk';
import { Connection, Keypair, PublicKey, Transaction, type TransactionInstruction } from '@solana/web3.js';
import bs58 from 'bs58';
import { describe, expect, it } from 'vitest';
import { decodeSquadsMessage, exportForSquads, OFFLINE_BLOCKHASH, planRuling, sameInstruction } from '../src/lib/ruling';

const pk = () => Keypair.generate().publicKey;

function setup(collateral: PublicKey | null) {
  const client = new BlockAssistClient('localnet', new Connection('http://127.0.0.1:8899'));
  const escrow = pk();
  const c: CaseAccount = {
    escrow,
    customer: pk(),
    assistant: pk(),
    opener: pk(),
    usdcMint: pk(),
    bondAmount: 10_000_000n,
    customerEvidence: new Uint8Array(32).fill(1),
    assistantEvidence: new Uint8Array(32),
    openedAt: 1n,
    evidenceDeadline: 2n,
    rulingDeadline: 3n,
    collateral,
    bump: 255,
  };
  // No RPC in unit tests: the flow's only read is the case account.
  client.getCase = async (e: PublicKey) => {
    expect(e.equals(escrow)).toBe(true);
    return c;
  };
  return { client, escrow, c };
}

describe('ruling instructions come from the SDK', () => {
  for (const collateral of [null, pk()]) {
    for (const refundCustomer of [true, false]) {
      it(`equals ruleIx output (refund=${refundCustomer}, collateral=${collateral ? 'locked' : 'none'})`, async () => {
        const { client, escrow, c } = setup(collateral);
        const mediator = pk();
        const plan = await planRuling(client, { mediator, escrow, refundCustomer });
        const winner = refundCustomer ? c.customer : c.assistant;
        expect(plan.winner.equals(winner)).toBe(true);
        const expectedRule = ruleIx(client.ids, { mediator, escrow, usdcMint: c.usdcMint, opener: c.opener, refundCustomer, winner, collateral: c.collateral });
        const expectedAta = createUsdcAtaIx(mediator, winner, c.usdcMint);
        expect(plan.instructions).toHaveLength(2);
        expect(sameInstruction(plan.instructions[0], expectedAta)).toBe(true);
        expect(sameInstruction(plan.instructions[1], expectedRule)).toBe(true);
        expect(plan.instructions[1].programId.equals(client.ids.dispute)).toBe(true);
        expect(plan.instructions[1].data[plan.instructions[1].data.length - 1]).toBe(refundCustomer ? 1 : 0);
      });
    }
  }
});

// Compiling into a message merges account flags (the payer becomes a writable signer); everything
// else must survive byte for byte.
function assertRoundTrip(orig: readonly TransactionInstruction[], decoded: readonly TransactionInstruction[], payer: PublicKey) {
  expect(decoded).toHaveLength(orig.length);
  orig.forEach((ix, i) => {
    const d = decoded[i];
    expect(d.programId.equals(ix.programId)).toBe(true);
    expect(Buffer.from(d.data).equals(Buffer.from(ix.data))).toBe(true);
    expect(d.keys.map((k) => k.pubkey.toBase58())).toEqual(ix.keys.map((k) => k.pubkey.toBase58()));
    d.keys.forEach((k, j) => {
      const o = ix.keys[j];
      if (k.pubkey.equals(payer)) return;
      expect([k.isSigner, k.isWritable]).toEqual([o.isSigner, o.isWritable]);
    });
  });
}

describe('Export for Squads', () => {
  it('round-trips the message and the unsigned transaction', async () => {
    const { client, escrow } = setup(pk());
    const vault = PublicKey.findProgramAddressSync([Buffer.from('vault')], pk())[0];
    const plan = await planRuling(client, { mediator: vault, escrow, refundCustomer: false });
    const out = exportForSquads(plan.instructions, vault);

    expect(out.vault).toBe(vault.toBase58());
    expect(out.recentBlockhash).toBe(OFFLINE_BLOCKHASH);
    const decoded = decodeSquadsMessage(out.messageBase58);
    expect(decoded.payer.equals(vault)).toBe(true);
    assertRoundTrip(plan.instructions, decoded.instructions, vault);

    const tx = Transaction.from(bs58.decode(out.transactionBase58));
    expect(tx.signatures.every((s) => s.signature === null)).toBe(true);
    expect(tx.feePayer?.equals(vault)).toBe(true);
    assertRoundTrip(plan.instructions, tx.instructions, vault);
    expect(bs58.encode(tx.compileMessage().serialize())).toBe(out.messageBase58);

    expect(out.instructions[1].programId).toBe(client.ids.dispute.toBase58());
    expect(out.instructions[1].dataHex).toBe(Buffer.from(plan.instructions[1].data).toString('hex'));
    expect(out.instructions[1].accounts[0]).toEqual({ pubkey: vault.toBase58(), isSigner: true, isWritable: plan.instructions[1].keys[0].isWritable });
  });

  it('keeps a supplied blockhash', async () => {
    const { client, escrow } = setup(null);
    const vault = pk();
    const plan = await planRuling(client, { mediator: vault, escrow, refundCustomer: true });
    const bh = pk().toBase58();
    expect(Transaction.from(bs58.decode(exportForSquads(plan.instructions, vault, bh).transactionBase58)).recentBlockhash).toBe(bh);
  });
});
