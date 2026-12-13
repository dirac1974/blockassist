import { createHash } from 'node:crypto';
import { ESCROW_STATUS_ORDER, EscrowStatus, LISTING_STATUS_ORDER, ListingStatus } from '@blockassist/sdk';
import { Keypair, PublicKey } from '@solana/web3.js';

// Hand-built Borsh account buffers (same layout as sdk/test/accounts.spec.ts).
export const disc = (name: string): Buffer => createHash('sha256').update(`account:${name}`).digest().subarray(0, 8);
const u64 = (v: bigint): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(v);
  return b;
};
const i64 = (v: bigint): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(v);
  return b;
};
const u32 = (v: number): Buffer => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return b;
};
export const fill = (n: number): Buffer => Buffer.alloc(32, n);
export const newKey = (): PublicKey => Keypair.generate().publicKey;

export type EscrowFixture = {
  customer: PublicKey;
  assistant?: PublicKey;
  expectedAssistant: PublicKey;
  usdcMint: PublicKey;
  amount: bigint;
  status: EscrowStatus;
  orderId?: Buffer;
  listingId?: Buffer;
  deliverableHash?: Buffer;
};

export function escrowData(f: EscrowFixture): Buffer {
  return Buffer.concat([
    disc('Escrow'),
    f.customer.toBuffer(),
    (f.assistant ?? PublicKey.default).toBuffer(),
    f.expectedAssistant.toBuffer(),
    f.orderId ?? fill(1),
    f.listingId ?? fill(2),
    fill(3),
    fill(4),
    f.deliverableHash ?? Buffer.alloc(32),
    f.usdcMint.toBuffer(),
    u64(f.amount),
    Buffer.from([ESCROW_STATUS_ORDER.indexOf(f.status)]),
    i64(100n),
    i64(200n),
    i64(0n),
    i64(0n),
    i64(0n),
    i64(0n),
    Buffer.from([0]),
    Buffer.from([254]),
  ]);
}

export function listingData(f: {
  lister: PublicKey;
  usdcMint: PublicKey;
  title: string;
  price: bigint;
  status: ListingStatus;
  expiresAt: bigint;
  listingId?: Buffer;
}): Buffer {
  const title = Buffer.from(f.title);
  return Buffer.concat([
    disc('Listing'),
    f.lister.toBuffer(),
    PublicKey.default.toBuffer(),
    f.listingId ?? fill(9),
    fill(8),
    f.usdcMint.toBuffer(),
    u64(f.price),
    u32(title.length),
    title,
    Buffer.from([LISTING_STATUS_ORDER.indexOf(f.status)]),
    i64(10n),
    i64(f.expiresAt),
    i64(0n),
    u64(50_000n),
    Buffer.from([255]),
  ]);
}

export function accountInfo(owner: PublicKey, data: Buffer) {
  return { owner, data, lamports: 1, executable: false, rentEpoch: 0 };
}
