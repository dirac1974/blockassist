import { createHash } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  decodeCase,
  decodeCollateral,
  decodeEscrow,
  decodeEscrowConfig,
  decodeListing,
  ESCROW_STATUS_ORDER,
  EscrowStatus,
  ListingStatus,
} from '../src/index.js';

const disc = (name: string) => createHash('sha256').update(`account:${name}`).digest().subarray(0, 8);
const u64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const i64 = (v: bigint) => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(v);
  return b;
};
const u32 = (v: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return b;
};
const fill = (n: number) => Buffer.alloc(32, n);
const key = () => Keypair.generate().publicKey;

describe('account decoders (hand-built Borsh buffers)', () => {
  it('Escrow, every state in on-chain order', () => {
    const [customer, assistant, expected, mint] = [key(), key(), key(), key()];
    ESCROW_STATUS_ORDER.forEach((status, idx) => {
      const data = Buffer.concat([
        disc('Escrow'),
        customer.toBuffer(),
        assistant.toBuffer(),
        expected.toBuffer(),
        fill(1),
        fill(2),
        fill(3),
        fill(4),
        fill(5),
        mint.toBuffer(),
        u64(25_000_000n),
        Buffer.from([idx]),
        i64(100n),
        i64(200n),
        i64(300n),
        i64(400n),
        i64(-1n),
        i64(0n),
        Buffer.from([1]),
        Buffer.from([254]),
      ]);
      const e = decodeEscrow(data);
      expect(e.status).toBe(status);
      expect(e.customer.equals(customer)).toBe(true);
      expect(e.assistant.equals(assistant)).toBe(true);
      expect(e.expectedAssistant.equals(expected)).toBe(true);
      expect(e.usdcMint.equals(mint)).toBe(true);
      expect(Buffer.from(e.orderId)).toEqual(fill(1));
      expect(Buffer.from(e.deliverableHash)).toEqual(fill(5));
      expect(e.amount).toBe(25_000_000n);
      expect([e.createdAt, e.fundedAt, e.acceptedAt, e.deliveredAt, e.disputedAt, e.resolvedAt]).toEqual([100n, 200n, 300n, 400n, -1n, 0n]);
      expect(e.frozen).toBe(true);
      expect(e.bump).toBe(254);
    });
    expect(ESCROW_STATUS_ORDER).toEqual([
      EscrowStatus.Initialized,
      EscrowStatus.Funded,
      EscrowStatus.InProgress,
      EscrowStatus.AwaitingAcceptance,
      EscrowStatus.Completed,
      EscrowStatus.Disputed,
      EscrowStatus.Refunded,
      EscrowStatus.Cancelled,
    ]);
  });

  it('rejects a buffer with the wrong discriminator', () => {
    expect(() => decodeEscrow(Buffer.concat([disc('Listing'), Buffer.alloc(400)]))).toThrow();
  });

  it('Listing', () => {
    const [lister, mint] = [key(), key()];
    const title = Buffer.from('Airport pickup');
    const data = Buffer.concat([
      disc('Listing'),
      lister.toBuffer(),
      PublicKey.default.toBuffer(),
      fill(9),
      fill(8),
      mint.toBuffer(),
      u64(12_340_000n),
      u32(title.length),
      title,
      Buffer.from([3]),
      i64(10n),
      i64(20n),
      i64(0n),
      u64(50_000n),
      Buffer.from([255]),
    ]);
    const l = decodeListing(data);
    expect(l.title).toBe('Airport pickup');
    expect(l.status).toBe(ListingStatus.Expired);
    expect(l.priceUsdcBase).toBe(12_340_000n);
    expect(l.feeAmount).toBe(50_000n);
    expect(l.expiresAt).toBe(20n);
    expect(Buffer.from(l.listingId)).toEqual(fill(9));
  });

  it('Case: default collateral key decodes to null', () => {
    const ks = [key(), key(), key(), key(), key()];
    const build = (collateral: PublicKey) =>
      Buffer.concat([
        disc('Case'),
        ...ks.map((k) => k.toBuffer()),
        u64(10_000_000n),
        fill(1),
        Buffer.alloc(32),
        i64(1n),
        i64(2n),
        i64(3n),
        collateral.toBuffer(),
        Buffer.from([7]),
      ]);
    const none = decodeCase(build(PublicKey.default));
    expect(none.collateral).toBeNull();
    expect(none.opener.equals(ks[3])).toBe(true);
    expect(none.bondAmount).toBe(10_000_000n);
    expect([none.openedAt, none.evidenceDeadline, none.rulingDeadline]).toEqual([1n, 2n, 3n]);
    const c = key();
    expect(decodeCase(build(c)).collateral?.equals(c)).toBe(true);
  });

  it('Collateral: derived balance and available', () => {
    const data = Buffer.concat([
      disc('Collateral'),
      key().toBuffer(),
      key().toBuffer(),
      u64(100n),
      u64(30n),
      u64(5n),
      u64(40n),
      u32(2),
      u64(0n),
      i64(0n),
      Buffer.alloc(32),
      Buffer.from([1]),
    ]);
    const c = decodeCollateral(data);
    expect(c.balance).toBe(65n);
    expect(c.available).toBe(25n);
    expect(c.lockCount).toBe(2);
  });

  it('EscrowConfig', () => {
    const mint = key();
    expect(decodeEscrowConfig(Buffer.concat([disc('EscrowConfig'), mint.toBuffer(), Buffer.from([9])])).usdcMint.equals(mint)).toBe(true);
  });
});
