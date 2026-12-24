import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PublicKey } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import * as sdk from '../src/index.js';

// contracts/ride-core/tests/draw.rs reads the same file.
const vectors = JSON.parse(readFileSync(join(__dirname, '..', '..', 'core', 'rules', 'draw-vectors.json'), 'utf8'));
const sha256 = (bytes: Uint8Array): Uint8Array => createHash('sha256').update(bytes).digest();
const hex = (s: string): Uint8Array => Buffer.from(s, 'hex');

describe('random draw', () => {
  it('limits', () => {
    expect(vectors.limits).toEqual({
      firstDrawAfter: Number(sdk.FIRST_DRAW_AFTER_SECS),
      redrawAfter: Number(sdk.REDRAW_AFTER_SECS),
      invitesPerList: sdk.INVITES_PER_LIST,
      minList: sdk.MIN_LIST,
      publicBeforeBooking: Number(sdk.PUBLIC_BEFORE_BOOKING_SECS),
      betweenPostings: Number(sdk.BETWEEN_POSTINGS_SECS),
    });
  });

  it('beacon numbers', () => {
    expect(vectors.rounds.length).toBeGreaterThan(0);
    for (const c of vectors.rounds) expect(sdk.beaconAt(BigInt(c.time))).toBe(BigInt(c.round));
    const { disputedAt, first, redraw, last } = vectors.panel;
    expect(sdk.firstDrawBeacon(BigInt(disputedAt))).toBe(BigInt(first.round));
    for (const c of [first, redraw, last]) expect(sdk.beaconAt(BigInt(c.time))).toBe(BigInt(c.round));
  });

  it('numbers that would favour the start of the list are skipped', () => {
    expect(vectors.accept.length).toBeGreaterThan(0);
    for (const c of vectors.accept) expect(sdk.isFairNumber(BigInt(c.x), c.n), JSON.stringify(c)).toBe(c.ok);
  });

  it('draws the same people as the program', () => {
    expect(vectors.draws.length).toBeGreaterThan(0);
    for (const c of vectors.draws) {
      const input = { randomness: hex(c.beaconRandomness), ride: hex(c.ride), disputedAt: BigInt(c.disputedAt), round: c.panelRound };
      const seed = sdk.drawSeed(sha256, input);
      expect(Buffer.from(seed).toString('hex')).toBe(c.seed);
      expect(sdk.drawFromList(sha256, seed, 'riders', c.riders, (i) => c.barredRiders.includes(i))).toEqual(c.riderPicks);
      expect(sdk.drawFromList(sha256, seed, 'drivers', c.drivers, (i) => c.barredDrivers.includes(i))).toEqual(c.driverPicks);
      expect(sdk.drawFifthSeat(sha256, seed, c.riders, c.drivers)).toBe(c.fifthSide);
    }
  });

  // Real hashes never give such a number, so this one does, on the first try only.
  it('a draw skips unfair numbers', () => {
    const madeUp = (bytes: Uint8Array) => new Uint8Array(32).fill(bytes.at(-4) || 255);
    const drawn = sdk.drawFromList(madeUp, new Uint8Array(32), 'riders', 20, () => false);
    expect(drawn).toEqual([1n, 2n, 3n, 4n, 5n].map((k) => Number((k * 0x0101010101010101n) % 20n)));
  });

  it('gives the seats in the order drawn', () => {
    expect(vectors.seats.length).toBeGreaterThan(0);
    for (const c of vectors.seats) {
      const claimed = Array.from({ length: 10 }, (_, place) => c.claimed.includes(place));
      expect(sdk.seatOrder(claimed, c.fifthSide), JSON.stringify(c)).toEqual(c.seats);
    }
  });

  describe('repeatDraw', () => {
    const person = (n: number) => new PublicKey(new Uint8Array(32).fill(n));
    const people = (from: number, count: number) => Array.from({ length: count }, (_, i) => person(from + i));
    const input = {
      signature: hex(vectors.panel.first.signature),
      ride: person(200),
      parties: { rider: person(201), driver: person(202), payer: person(203) },
      disputedAt: BigInt(vectors.panel.disputedAt),
      pool: { riders: people(1, 20), drivers: people(101, 20) },
      firstRound: null,
    };
    const keys = (r: sdk.DrawResult) => r.invited.map((key) => key?.toBase58() ?? null);

    const without = (...[rider, driver, payer]: PublicKey[]) => sdk.repeatDraw(sha256, { ...input, parties: { rider, driver, payer } });

    it('invites five of each list, but not the people of the ride or of the first round', () => {
      const all = sdk.repeatDraw(sha256, input);
      expect(new Set(keys(all)).size).toBe(10);
      expect(all.invited.map((key) => key!.toBytes()[0] > 100)).toEqual([...Array(5).fill(false), ...Array(5).fill(true)]);
      const again = sdk.repeatDraw(sha256, { ...input, firstRound: all.invited });
      expect(new Set([...keys(all), ...keys(again)]).size).toBe(20);
      expect(keys(sdk.repeatDraw(sha256, { ...input, firstRound: [] }))).not.toEqual(keys(all));
      // Everybody else keeps their place in the order.
      const [first, second, third] = all.invited.map((key) => key!);
      expect(keys(without(first, second, third)).slice(0, 2)).toEqual(keys(all).slice(3, 5));
    });

    it('somebody in both lists is invited once, and too few people leave places empty', () => {
      const same = people(1, 20);
      expect(new Set(keys(sdk.repeatDraw(sha256, { ...input, pool: { riders: same, drivers: same } }))).size).toBe(10);
      const few = sdk.repeatDraw(sha256, { ...input, firstRound: input.pool.riders.slice(3) });
      expect(few.invited.slice(3, 5)).toEqual([null, null]);
      expect(few.invited.filter((key) => key === null)).toHaveLength(2);
    });

    it('refuses a signature of the wrong length', () => {
      expect(() => sdk.repeatDraw(sha256, { ...input, signature: new Uint8Array(32) })).toThrow(/64 bytes/);
    });
  });

  it('lists count 72 hours after they were posted', () => {
    const wait = sdk.PUBLIC_BEFORE_BOOKING_SECS;
    expect([wait - 1n, wait].map((after) => sdk.wasPublicBeforeBooking(1_000n, 1_000n + after))).toEqual([false, true]);
    expect(sdk.wasPublicBeforeBooking(0n, 1_800_000_000n)).toBe(false);
  });
});
