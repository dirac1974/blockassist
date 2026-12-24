// The random draw of a ride panel, the same as contracts/ride-core/src/draw.rs. With it anyone can
// repeat a draw from public data. core/rules/draw-vectors.json holds the shared cases.
//
// An operator who fills the lists still decides. Repeating a draw shows that nobody picked the people
// for this ride; it says nothing about who is in the lists.

import type { PublicKey } from '@solana/web3.js';
import type { PoolAccount, RideAccount } from './accounts.js';
import {
  DRAND_GENESIS,
  DRAND_PERIOD,
  FIRST_DRAW_AFTER_SECS,
  INVITES_PER_LIST,
  PUBLIC_BEFORE_BOOKING_SECS,
} from './constants.js';
import { assertBytes32 } from './pda.js';

export type Sha256 = (bytes: Uint8Array) => Uint8Array;

const TWO_64 = 1n << 64n;
const MAX_TRIES = 256;
const SEATS = 5;
const STREAM = { riders: 0, drivers: 1, fifthSeat: 2 } as const;

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const join = (...parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => [...part]));

function littleEndian(size: 4 | 8, value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigInt64(0, value, true);
  return out.subarray(0, size);
}

// The number of the first drand beacon published at or after `time` (unix seconds).
export function beaconAt(time: bigint): bigint {
  const elapsed = time > DRAND_GENESIS ? time - DRAND_GENESIS : 0n;
  return (elapsed + DRAND_PERIOD - 1n) / DRAND_PERIOD + 1n;
}

// The beacon that decides the first panel. A redraw uses PanelAccount.redrawBeacon.
export function firstDrawBeacon(disputedAt: bigint): bigint {
  return beaconAt(disputedAt + FIRST_DRAW_AFTER_SECS);
}

// Whether x % n is fair. The last, incomplete run of n numbers below 2^64 is left out.
export function isFairNumber(x: bigint, n: number): boolean {
  return x < TWO_64 - (TWO_64 % BigInt(n));
}

// randomness: the SHA-256 of the beacon's signature.
export function drawSeed(sha256: Sha256, p: { randomness: Uint8Array; ride: Uint8Array; disputedAt: bigint; round: number }): Uint8Array {
  return sha256(
    join(text('blockassist:draw:1'), assertBytes32(p.randomness, 'randomness'), p.ride, littleEndian(8, p.disputedAt), Uint8Array.of(p.round)),
  );
}

function pick(sha256: Sha256, seed: Uint8Array, stream: number, count: number, want: number, barred: (index: number) => boolean): number[] {
  const picked: number[] = [];
  for (let k = 0; k < MAX_TRIES && picked.length < want && count > 0; k++) {
    const hash = sha256(join(text('blockassist:pick:1'), seed, Uint8Array.of(stream), littleEndian(4, BigInt(k))));
    const x = new DataView(hash.buffer, hash.byteOffset, 8).getBigUint64(0, true);
    const index = Number(x % BigInt(count));
    if (isFairNumber(x, count) && !picked.includes(index) && !barred(index)) picked.push(index);
  }
  return picked;
}

// Positions in one list, in the order drawn. Fewer than five only if too few people are left.
export function drawFromList(
  sha256: Sha256,
  seed: Uint8Array,
  list: 'riders' | 'drivers',
  count: number,
  barred: (index: number) => boolean,
): number[] {
  return pick(sha256, seed, STREAM[list], count, INVITES_PER_LIST, barred);
}

export function drawFifthSeat(sha256: Sha256, seed: Uint8Array, riders: number, drivers: number): 'rider' | 'driver' {
  const [index] = pick(sha256, seed, STREAM.fifthSeat, riders + drivers, 1, () => false);
  return index !== undefined && index < riders ? 'rider' : 'driver';
}

export interface DrawInput {
  // The 64 bytes drand published for the beacon of this round.
  signature: Uint8Array;
  ride: PublicKey;
  // The ride's own people are passed over. Nobody else is, whatever role they hold.
  parties: Pick<RideAccount, 'rider' | 'driver' | 'payer'>;
  disputedAt: bigint;
  pool: Pick<PoolAccount, 'riders' | 'drivers'>;
  // For a redraw, PanelAccount.invited of the first round: these ten are passed over too. null for
  // the first draw.
  firstRound: readonly (PublicKey | null)[] | null;
}

export interface DrawResult {
  // By place: riders 0-4, drivers 5-9. null if too few people could be drawn.
  invited: (PublicKey | null)[];
  fifthSeat: 'rider' | 'driver';
}

// What draw_panel writes for these inputs. Does not check the signature; the program does.
export function repeatDraw(sha256: Sha256, p: DrawInput): DrawResult {
  if (p.signature.length !== 64) throw new Error(`a beacon signature has 64 bytes, got ${p.signature.length}`);
  const seed = drawSeed(sha256, { randomness: sha256(p.signature), ride: p.ride.toBytes(), disputedAt: p.disputedAt, round: p.firstRound ? 1 : 0 });
  const { riders, drivers } = p.pool;
  const { rider, driver, payer } = p.parties;
  const barred = new Set([rider, driver, payer, ...(p.firstRound ?? [])].map((key) => key?.toBase58()));
  const draw = (list: 'riders' | 'drivers') => {
    const people = p.pool[list];
    return drawFromList(sha256, seed, list, people.length, (i) => barred.has(people[i].toBase58())).map((i) => people[i]);
  };
  const five = (people: PublicKey[]) => Array.from({ length: INVITES_PER_LIST }, (_, i) => people[i] ?? null);

  const drawnRiders = draw('riders');
  // Somebody in both lists is drawn once.
  drawnRiders.forEach((key) => barred.add(key.toBase58()));
  return {
    invited: [...five(drawnRiders), ...five(draw('drivers'))],
    fifthSeat: drawFifthSeat(sha256, seed, riders.length, drivers.length),
  };
}

// Which places get the seats, by seat. Two riders and two drivers first, then whoever is left,
// starting with the side drawn for the fifth seat. How fast somebody claimed does not count.
export function seatOrder(claimed: readonly boolean[], fifthSeat: 'rider' | 'driver'): number[] {
  const places = claimed.flatMap((yes, place) => (yes ? [place] : []));
  const riders = places.filter((place) => place < INVITES_PER_LIST);
  const drivers = places.filter((place) => place >= INVITES_PER_LIST);
  const rest = [riders.slice(2), drivers.slice(2)];
  if (fifthSeat === 'driver') rest.reverse();
  return [...riders.slice(0, 2), ...drivers.slice(0, 2), ...rest.flat()].slice(0, SEATS);
}

// Whether a ride booked at bookedAt can use lists posted at postedAt. The newest such lists apply.
export function wasPublicBeforeBooking(postedAt: bigint, bookedAt: bigint): boolean {
  return postedAt !== 0n && postedAt + PUBLIC_BEFORE_BOOKING_SECS <= bookedAt;
}
