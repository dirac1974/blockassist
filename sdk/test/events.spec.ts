import { createHash } from 'node:crypto';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { EscrowStatus, IDL_PROGRAM_IDS as ids, parseEvents } from '../src/index.js';

const disc = (name: string) => createHash('sha256').update(`event:${name}`).digest().subarray(0, 8);
const u64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const data = (b: Buffer) => `Program data: ${b.toString('base64')}`;

describe('parseEvents', () => {
  it('decodes events of nested CPIs in log order and attributes them to the executing program', () => {
    const escrowKey = Keypair.generate().publicKey;
    const winner = Keypair.generate().publicKey;
    const mediator = Keypair.generate().publicKey;
    const orderId = Buffer.alloc(32, 4);
    const actor = Keypair.generate().publicKey;
    const logs = [
      `Program ${ids.dispute.toBase58()} invoke [1]`,
      'Program log: Instruction: Rule',
      `Program ${ids.escrow.toBase58()} invoke [2]`,
      'Program log: Instruction: ResolveDispute',
      data(Buffer.concat([disc('EscrowEvent'), orderId, Buffer.from([5, 6]), actor.toBuffer(), u64(42n)])),
      data(Buffer.concat([disc('EscrowResolved'), Buffer.from([1]), u64(20_000_000n)])),
      `Program ${ids.escrow.toBase58()} consumed 10000 of 190000 compute units`,
      `Program ${ids.escrow.toBase58()} success`,
      data(
        Buffer.concat([disc('CaseRuled'), escrowKey.toBuffer(), mediator.toBuffer(), Buffer.from([1]), winner.toBuffer(), u64(10_000_000n)]),
      ),
      `Program ${ids.dispute.toBase58()} success`,
      // An unknown program's data line is ignored.
      `Program ${Keypair.generate().publicKey.toBase58()} invoke [1]`,
      data(Buffer.from('not an event')),
      'Program X success',
    ];
    const events = parseEvents(ids, logs);
    expect(events.map((e) => `${e.program}.${e.name}`)).toEqual(['escrow.escrowEvent', 'escrow.escrowResolved', 'dispute.caseRuled']);

    const [transition, resolved, ruled] = events;
    if (transition.name !== 'escrowEvent' || resolved.name !== 'escrowResolved' || ruled.name !== 'caseRuled') throw new Error('order');
    expect(transition.data.from).toBe(EscrowStatus.Disputed);
    expect(transition.data.to).toBe(EscrowStatus.Refunded);
    expect(transition.data.slot).toBe(42n);
    expect(Buffer.from(transition.data.orderId)).toEqual(orderId);
    expect(transition.data.actor.equals(actor)).toBe(true);
    expect(resolved.data).toEqual({ refundCustomer: true, amount: 20_000_000n });
    expect(ruled.data.winner.equals(winner)).toBe(true);
    expect(ruled.data.bondAmount).toBe(10_000_000n);
  });
});
