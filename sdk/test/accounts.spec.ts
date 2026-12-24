import { createHash } from 'node:crypto';
import { Keypair, PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import {
  decodeCase,
  decodeClaims,
  decodeCollateral,
  decodeEscrow,
  decodeDisputeConfig,
  decodeEscrowConfig,
  decodeListing,
  decodeJuryConfig,
  decodeMarketplaceConfig,
  decodePanel,
  decodePool,
  decodeRide,
  decodeRidesConfig,
  ESCROW_STATUS_ORDER,
  EscrowStatus,
  ListingStatus,
  RIDE_STATUS_ORDER,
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
      expect('frozen' in e).toBe(false);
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

  it('Ride, every state in on-chain order, with and without offers', () => {
    const [rider, driver, payer, mint] = [key(), key(), key(), key()];
    const ride = (state: number, offers: Buffer[]) =>
      Buffer.concat([
        disc('Ride'),
        Buffer.from([1]),
        ...[rider, driver, payer].map((k) => k.toBuffer()),
        fill(1),
        fill(2),
        mint.toBuffer(),
        u64(14_200_000n),
        Buffer.from([state]),
        ...[100n, 200n, 300n, 400n, 500n].map(i64),
        Buffer.from([1]),
        i64(600n),
        i64(700n),
        ...offers,
        u64(3_550_000n),
        u64(10_650_000n),
        Buffer.from([253]),
        Buffer.alloc(64),
      ]);
    const none = Buffer.from([0]);
    const some = (v: bigint) => Buffer.concat([Buffer.from([1]), u64(v)]);
    expect(RIDE_STATUS_ORDER).toHaveLength(9);
    RIDE_STATUS_ORDER.forEach((status, i) => {
      expect(decodeRide(ride(i, [none, some(3_550_000n), some(4_000_000n)]))).toEqual({
        version: 1,
        rider,
        driver,
        payer,
        rideId: Uint8Array.from(fill(1)),
        termsHash: Uint8Array.from(fill(2)),
        usdcMint: mint,
        fare: 14_200_000n,
        status,
        bookedAt: 100n,
        acceptedAt: 200n,
        arrivedAt: 300n,
        startedAt: 400n,
        endedAt: 500n,
        endedByTimeout: true,
        disputedAt: 600n,
        settledAt: 700n,
        riderOffer: null,
        driverOffer: 3_550_000n,
        highestDriverOffer: 4_000_000n,
        riderDue: 3_550_000n,
        driverDue: 10_650_000n,
        bump: 253,
      });
    });
    expect(decodeRide(ride(0, [none, none, none])).highestDriverOffer).toBeNull();
  });

  it('Panel: what has not happened yet is null', () => {
    const [ride, payer] = [key(), key()];
    const invited = Array.from({ length: 9 }, key);
    const none = Buffer.alloc(32);
    const encode = (round: number, redrawBeacon: bigint) =>
      Buffer.concat([
        disc('Panel'),
        ride.toBuffer(),
        i64(100n),
        Buffer.from([round]),
        payer.toBuffer(),
        u64(3n),
        u64(22_826_309n),
        u64(redrawBeacon),
        ...invited.map((r) => r.toBuffer()),
        none,
        Buffer.from([1, 1, 0, 0, 0, 1, 0, 0, 0, 0]),
        Buffer.from([1]),
        ...[0, 1, 5].map((i) => invited[i].toBuffer()),
        none,
        none,
        ...[7, 8, 9, 0, 0].map(fill),
        Buffer.from([0, 5, 255, 255, 255]),
        i64(200n),
        i64(300n),
        i64(400n),
        Buffer.from([252]),
      ]);
    const panel = {
      ride,
      disputedAt: 100n,
      round: 0,
      payer,
      pool: 3n,
      beacon: 22_826_309n,
      redrawBeacon: 22_905_709n,
      invited: [...invited, null],
      claimed: [true, true, false, false, false, true, false, false, false, false],
      fifthSeat: 'rider',
      reviewers: [invited[0], invited[1], invited[5], null, null],
      commitments: [...[7, 8, 9].map((n) => Uint8Array.from(fill(n))), null, null],
      votes: [0, 5, null, null, null],
      claimDeadline: 200n,
      commitDeadline: 300n,
      openingDeadline: 400n,
      bump: 252,
    };
    expect(decodePanel(encode(0, 22_905_709n))).toEqual(panel);
    expect(decodePanel(encode(1, 0n))).toEqual({ ...panel, round: 1, redrawBeacon: null });
  });

  it('Pool: the lists follow the header', () => {
    const [payer, operator, a, b, c] = [key(), key(), key(), key(), key()];
    const none = Buffer.alloc(32);
    const encode = (signer: Buffer, eligibility: Buffer, content: Buffer, postedAt: bigint) => {
      const counts = Buffer.alloc(16);
      [2, 1, 1, 0].forEach((n, i) => counts.writeUInt32LE(n, 4 * i));
      const header = [disc('Pool'), u64(4n), payer.toBuffer(), counts, signer, eligibility, content, i64(postedAt), Buffer.from([251])];
      return Buffer.concat([...header, ...[a, b, c].map((k) => k.toBuffer())]);
    };
    const [eligibility, content] = [6, 7].map((n) => Buffer.from(fill(n)));
    const hashes = { eligibility: Uint8Array.from(eligibility), content: Uint8Array.from(content) };
    const pool = { epoch: 4n, payer, riders: [a, b], drivers: [c], keptRiders: 1, keptDrivers: 0, operator, ...hashes, postedAt: 900n, bump: 251 };
    expect(decodePool(encode(operator.toBuffer(), eligibility, content, 900n))).toEqual(pool);
    expect(decodePool(encode(operator.toBuffer(), eligibility, content, 0n))).toEqual({ ...pool, postedAt: null });
    expect(decodePool(encode(none, none, none, 0n))).toEqual({ ...pool, operator: null, eligibility: null, content: null, postedAt: null });
  });

  it('Claims: free entries are left out', () => {
    const [reviewer, payer, panel] = [key(), key(), key()];
    const free = Buffer.alloc(48);
    const claim = Buffer.concat([panel.toBuffer(), i64(10n), i64(20n)]);
    const data = Buffer.concat([disc('Claims'), reviewer.toBuffer(), payer.toBuffer(), free, claim, ...Array(10).fill(free), Buffer.from([250])]);
    expect(decodeClaims(data)).toEqual({ reviewer, payer, latest: [{ panel, claimedAt: 10n, busyUntil: 20n }], bump: 250 });
  });

  it('JuryConfig', () => {
    const [admin, operator, approver, pendingOperator, pendingApprover] = [key(), key(), key(), key(), key()];
    const empty = Buffer.alloc(32);
    const encode = (newOperator: Buffer, newApprover: Buffer) => {
      const roles = [admin.toBuffer(), empty, operator.toBuffer(), newOperator, approver.toBuffer(), newApprover];
      return Buffer.concat([disc('JuryConfig'), ...roles, u64(7n), u64(2n), Buffer.from([249])]);
    };
    const roles = { admin, pendingAdmin: null, operator, pendingOperator: null, approver, pendingApprover: null };
    const none = { ...roles, poolsPosted: 7n, oldestPool: 2n, bump: 249 };
    expect(decodeJuryConfig(encode(empty, empty))).toEqual(none);
    expect(decodeJuryConfig(encode(pendingOperator.toBuffer(), empty))).toEqual({ ...none, pendingOperator });
    expect(decodeJuryConfig(encode(empty, pendingApprover.toBuffer()))).toEqual({ ...none, pendingApprover });
  });

  it('RidesConfig', () => {
    const [admin, mint] = [key(), key()];
    const data = Buffer.concat([disc('RidesConfig'), admin.toBuffer(), Buffer.alloc(32), mint.toBuffer(), Buffer.from([1, 250])]);
    expect(decodeRidesConfig(data)).toEqual({ admin, pendingAdmin: null, paused: true, usdcMint: mint, bump: 250 });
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

  it('EscrowConfig: admin, pending admin (default key -> null), paused', () => {
    const [admin, pending, mint] = [key(), key(), key()];
    const build = (p: PublicKey, paused: number) =>
      Buffer.concat([disc('EscrowConfig'), admin.toBuffer(), p.toBuffer(), mint.toBuffer(), Buffer.from([paused]), Buffer.from([9])]);
    const none = decodeEscrowConfig(build(PublicKey.default, 0));
    expect(none.admin.equals(admin)).toBe(true);
    expect(none.pendingAdmin).toBeNull();
    expect(none.usdcMint.equals(mint)).toBe(true);
    expect([none.paused, none.bump]).toEqual([false, 9]);
    const proposed = decodeEscrowConfig(build(pending, 1));
    expect(proposed.pendingAdmin?.equals(pending)).toBe(true);
    expect(proposed.paused).toBe(true);
  });

  it('DisputeConfig and MarketplaceConfig field order', () => {
    const [admin, mediator, mint, treasury] = [key(), key(), key(), key()];
    const d = decodeDisputeConfig(
      Buffer.concat([disc('DisputeConfig'), admin.toBuffer(), PublicKey.default.toBuffer(), mediator.toBuffer(), mint.toBuffer(), Buffer.from([1, 7])]),
    );
    expect([d.admin.equals(admin), d.pendingAdmin, d.mediator.equals(mediator), d.usdcMint.equals(mint), d.paused, d.bump]).toEqual([
      true,
      null,
      true,
      true,
      true,
      7,
    ]);
    const m = decodeMarketplaceConfig(
      Buffer.concat([disc('MarketplaceConfig'), admin.toBuffer(), PublicKey.default.toBuffer(), mint.toBuffer(), treasury.toBuffer(), Buffer.from([0, 3])]),
    );
    expect([m.feeTreasury.equals(treasury), m.usdcMint.equals(mint), m.paused]).toEqual([true, true, false]);
  });
});
