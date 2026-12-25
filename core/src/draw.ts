import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { RULES } from './rules';
import type { EpochMs, Role } from './types';

// The random draw of a panel, number for number the same as contracts/ride-core/src/draw.rs. Checked against
// rules/draw-vectors.json. The random bytes come from outside: this file neither makes nor knows where they are from.

const TWO_64 = 1n << 64n;
const MAX_TRIES = 256;
const STREAM = { rider: 0, driver: 1, fifthSeat: 2 } as const;
/** People asked from each list. */
export const INVITES_PER_LIST = (RULES.panel.seats * RULES.panel.invitesPerSeat) / 2;

function littleEndian(size: 4 | 8, value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigInt64(0, BigInt(value), true);
  return bytes.subarray(0, size);
}

export interface SeedInput {
  randomness: Uint8Array; // 32 bytes
  ride: Uint8Array; // 32 bytes: on-chain the address of the ride
  disputedAt: EpochMs;
  round: number; // 0, then 1 for the redraw
}

export function drawSeed({ randomness, ride, disputedAt, round }: SeedInput): Uint8Array {
  if (randomness.length !== 32 || ride.length !== 32) throw new RangeError('The random bytes and the ride need 32 bytes each');
  return sha256(concatBytes(utf8ToBytes('blockassist:draw:1'), randomness, ride, littleEndian(8, Math.floor(disputedAt / 1000)), Uint8Array.of(round)));
}

/** Whether x % n favors nobody. The last, incomplete run of n numbers below 2^64 is left out. */
export const isFairNumber = (x: bigint, n: number): boolean => x < TWO_64 - (TWO_64 % BigInt(n));

function pick(seed: Uint8Array, stream: number, count: number, want: number, barred: (index: number) => boolean): number[] {
  const picked: number[] = [];
  for (let k = 0; k < MAX_TRIES && picked.length < want; k++) {
    const hash = sha256(concatBytes(utf8ToBytes('blockassist:pick:1'), seed, Uint8Array.of(stream), littleEndian(4, k)));
    const x = new DataView(hash.buffer, hash.byteOffset, 8).getBigUint64(0, true);
    const index = Number(x % BigInt(count));
    if (isFairNumber(x, count) && !picked.includes(index) && !barred(index)) picked.push(index);
  }
  return picked;
}

/** Positions in one list, in the order drawn. Fewer than five only if too few people are left. */
export const drawFromList = (seed: Uint8Array, list: Role, count: number, barred: (index: number) => boolean): number[] =>
  pick(seed, STREAM[list], count, INVITES_PER_LIST, barred);

/** Which side the fifth seat goes to first. A longer list makes its side more likely. */
export const drawFifthSeat = (seed: Uint8Array, riders: number, drivers: number): Role =>
  (pick(seed, STREAM.fifthSeat, riders + drivers, 1, () => false)[0]! < riders ? 'rider' : 'driver');

/**
 * Which places get the seats, by seat. Riders have the places 0 to 4 and drivers 5 to 9, in the order drawn. Two of
 * each first, then whoever is left, starting with the side drawn for the fifth seat. Answering fast does not count.
 */
export function seatOrder(saidYes: readonly boolean[], fifthSeat: Role): number[] {
  const { seats, riderSeats, driverSeats } = RULES.panel;
  const places = saidYes.flatMap((yes, place) => (yes ? [place] : []));
  const riders = places.filter((place) => place < INVITES_PER_LIST);
  const drivers = places.filter((place) => place >= INVITES_PER_LIST);
  const rest = [riders.slice(riderSeats), drivers.slice(driverSeats)];
  if (fifthSeat === 'driver') rest.reverse();
  return [...riders.slice(0, riderSeats), ...drivers.slice(0, driverSeats), ...rest.flat()].slice(0, seats);
}
