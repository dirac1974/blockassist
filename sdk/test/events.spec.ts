import { createHash } from 'node:crypto';
import { utils } from '@coral-xyz/anchor';
import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  EVENT_IX_TAG,
  EscrowStatus,
  RideParty,
  RideSettledBy,
  RideStatus,
  IDL_PROGRAM_IDS as ids,
  eventAuthorityPda,
  innerInstructions,
  parseCpiEvents,
  parseEvents,
  parseTransactionEvents,
  type BlockAssistEvent,
  type TransactionLike,
} from '../src/index.js';

const disc = (name: string) => createHash('sha256').update(`event:${name}`).digest().subarray(0, 8);
const u64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const data = (b: Buffer) => `Program data: ${b.toString('base64')}`;
const key = () => Keypair.generate().publicKey;

const escrowKey = key();
const caseKey = key();
const winner = key();
const mediator = key();
const actor = key();
const orderId = Buffer.alloc(32, 4);
// Escrow state indexes: Disputed = 5, Refunded = 6.
const transition = Buffer.concat([disc('EscrowEvent'), escrowKey.toBuffer(), orderId, Buffer.from([5, 6]), actor.toBuffer(), u64(42n)]);
const resolved = Buffer.concat([disc('EscrowResolved'), escrowKey.toBuffer(), Buffer.from([1]), u64(20_000_000n)]);
const ruled = Buffer.concat([
  disc('CaseRuled'),
  caseKey.toBuffer(),
  escrowKey.toBuffer(),
  mediator.toBuffer(),
  Buffer.from([1]),
  winner.toBuffer(),
  u64(10_000_000n),
]);

function expectRuling(events: BlockAssistEvent[]) {
  expect(events.map((e) => `${e.program}.${e.name}`)).toEqual(['escrow.escrowEvent', 'escrow.escrowResolved', 'dispute.caseRuled']);
  const [t, r, c] = events;
  if (t.name !== 'escrowEvent' || r.name !== 'escrowResolved' || c.name !== 'caseRuled') throw new Error('order');
  expect(t.data.escrow.equals(escrowKey)).toBe(true);
  expect(t.data.from).toBe(EscrowStatus.Disputed);
  expect(t.data.to).toBe(EscrowStatus.Refunded);
  expect(t.data.slot).toBe(42n);
  expect(Buffer.from(t.data.orderId)).toEqual(orderId);
  expect(t.data.actor.equals(actor)).toBe(true);
  expect(r.data).toEqual({ escrow: escrowKey, refundCustomer: true, amount: 20_000_000n });
  expect(c.data.case.equals(caseKey)).toBe(true);
  expect(c.data.winner.equals(winner)).toBe(true);
  expect(c.data.bondAmount).toBe(10_000_000n);
}

const cpiData = (event: Buffer) => Buffer.concat([Buffer.from(EVENT_IX_TAG), event]);

// A dispute.rule transaction as getTransaction returns it: inner instructions are the CPI into
// escrow resolve_dispute, escrow's two event self-CPIs and dispute's own event self-CPI.
function ruleTx(overrides: { escrowAuthority?: PublicKey; err?: unknown } = {}): TransactionLike {
  const keys = [key(), ids.dispute, ids.escrow, eventAuthorityPda(ids.dispute), overrides.escrowAuthority ?? eventAuthorityPda(ids.escrow), escrowKey];
  const ix = (programIdIndex: number, accounts: number[], bytes: Buffer) => ({ programIdIndex, accounts, data: utils.bytes.bs58.encode(bytes) });
  return {
    transaction: { message: { staticAccountKeys: keys } },
    meta: {
      err: overrides.err ?? null,
      logMessages: [],
      innerInstructions: [
        {
          index: 0,
          instructions: [
            ix(2, [5], Buffer.from('resolve_dispute call')),
            ix(2, [4], cpiData(transition)),
            ix(2, [4], cpiData(resolved)),
            ix(1, [3], cpiData(ruled)),
          ],
        },
      ],
      loadedAddresses: { writable: [], readonly: [] },
    },
  };
}

describe('parseCpiEvents / parseTransactionEvents (emit_cpi!)', () => {
  it('decodes event self-CPIs of nested programs in execution order', () => {
    expectRuling(parseTransactionEvents(ids, ruleTx()));
    expect(parseCpiEvents(ids, innerInstructions(ruleTx()))).toHaveLength(3);
  });

  it('ignores event data whose account is not that program event authority', () => {
    const forged = parseTransactionEvents(ids, ruleTx({ escrowAuthority: key() }));
    expect(forged.map((e) => e.name)).toEqual(['caseRuled']);
  });

  it('a failed transaction has no events', () => {
    expect(parseTransactionEvents(ids, ruleTx({ err: { InstructionError: [0, { Custom: 1 }] } }))).toEqual([]);
  });

  it('resolves account indexes through address lookup tables', () => {
    const tx = ruleTx();
    const fromTable = tx.transaction.message.staticAccountKeys!.pop()!; // escrowKey, index 5
    tx.meta!.loadedAddresses = { writable: [], readonly: [fromTable] };
    expect(innerInstructions(tx)[0].accounts[0].equals(escrowKey)).toBe(true);
    expectRuling(parseTransactionEvents(ids, tx));
  });

  it('falls back to log parsing when there are no event CPIs (pre-CONTRACT-005 deployments)', () => {
    const tx: TransactionLike = {
      transaction: { message: { accountKeys: [key()] } },
      meta: {
        err: null,
        innerInstructions: [],
        logMessages: [
          `Program ${ids.dispute.toBase58()} invoke [1]`,
          `Program ${ids.escrow.toBase58()} invoke [2]`,
          data(transition),
          data(resolved),
          `Program ${ids.escrow.toBase58()} success`,
          data(ruled),
          `Program ${ids.dispute.toBase58()} success`,
        ],
      },
    };
    expectRuling(parseTransactionEvents(ids, tx));
  });
});

describe('rides events', () => {
  it('decode states, settlement reasons and parties to their names', () => {
    const ride = key();
    const by = key();
    const destination = key();
    // RideState: InTrip = 3, Ended = 4; SettledBy: Agreement = 3, Concession = 6; Party: Driver = 1.
    const moved = Buffer.concat([disc('RideMoved'), ride.toBuffer(), Buffer.from([3, 4]), by.toBuffer(), u64(99n)]);
    const settled = Buffer.concat([disc('RideSettled'), ride.toBuffer(), Buffer.from([3]), u64(1n), u64(2n)]);
    const conceded = Buffer.concat([disc('RideSettled'), ride.toBuffer(), Buffer.from([6]), u64(0n), u64(3n)]);
    const paid = Buffer.concat([disc('RidePaid'), ride.toBuffer(), Buffer.from([1]), u64(2n), destination.toBuffer()]);
    const inner = [moved, settled, conceded, paid].map((e) => ({ programId: ids.rides, accounts: [eventAuthorityPda(ids.rides)], data: cpiData(e) }));
    expect(parseCpiEvents(ids, inner)).toEqual([
      { program: 'rides', name: 'rideMoved', data: { ride, from: RideStatus.InTrip, to: RideStatus.Ended, by, at: 99n } },
      { program: 'rides', name: 'rideSettled', data: { ride, by: RideSettledBy.Agreement, riderAmount: 1n, driverAmount: 2n } },
      { program: 'rides', name: 'rideSettled', data: { ride, by: RideSettledBy.Concession, riderAmount: 0n, driverAmount: 3n } },
      { program: 'rides', name: 'ridePaid', data: { ride, to: RideParty.Driver, amount: 2n, destination } },
    ]);
  });
});

describe('parseEvents (logs)', () => {
  it('decodes events of nested CPIs in log order and attributes them to the executing program', () => {
    const logs = [
      `Program ${ids.dispute.toBase58()} invoke [1]`,
      'Program log: Instruction: Rule',
      `Program ${ids.escrow.toBase58()} invoke [2]`,
      'Program log: Instruction: ResolveDispute',
      data(transition),
      data(resolved),
      `Program ${ids.escrow.toBase58()} consumed 10000 of 190000 compute units`,
      `Program ${ids.escrow.toBase58()} success`,
      data(ruled),
      `Program ${ids.dispute.toBase58()} success`,
      // An unknown program's data line is ignored.
      `Program ${key().toBase58()} invoke [1]`,
      data(Buffer.from('not an event')),
      'Program X success',
    ];
    expectRuling(parseEvents(ids, logs));
  });
});
