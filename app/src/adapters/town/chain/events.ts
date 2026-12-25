import { sha256 } from '@noble/hashes/sha2.js';
import { equalBytes, Reader, utf8, type Address } from './bytes';
import { stateAt, type ChainState } from './accounts';
import { toCents } from './rides';

// What the program announced about a ride. It only explains what the account says (who cancelled, how a fare was
// divided); state and money are never taken from here.

export type SettledBy = 'cancel' | 'rider' | 'clock' | 'agreement' | 'panel' | 'fallback' | 'concession';
const SETTLED_BY: readonly SettledBy[] = ['cancel', 'rider', 'clock', 'agreement', 'panel', 'fallback', 'concession'];

export type RideNews =
  | { news: 'moved'; ride: Address; from: ChainState; to: ChainState; by: Address; at: number }
  | { news: 'disputed'; ride: Address; by: Address; askedCents: number }
  | { news: 'offered'; ride: Address; by: Address; refundCents: number }
  | { news: 'settled'; ride: Address; by: SettledBy; riderCents: number; driverCents: number };

const EVENT_CALL = Uint8Array.of(0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d); // in front of every event a program sends to itself
const mark = (name: string): Uint8Array => sha256(utf8(`event:${name}`)).slice(0, 8);

const READ: readonly [Uint8Array, (r: Reader) => RideNews][] = [
  [mark('RideMoved'), (r) => ({ news: 'moved', ride: r.address(), from: stateAt(r.u8()), to: stateAt(r.u8()), by: r.address(), at: Number(r.i64()) })],
  [mark('DisputeOpened'), (r) => ({ news: 'disputed', ride: r.address(), by: r.address(), askedCents: toCents(r.u64()) })],
  [mark('OfferMade'), (r) => ({ news: 'offered', ride: r.address(), by: r.address(), refundCents: toCents(r.u64()) })],
  [mark('RideSettled'), (r) => ({ news: 'settled', ride: r.address(), by: settledBy(r.u8()), riderCents: toCents(r.u64()), driverCents: toCents(r.u64()) })],
];

function settledBy(index: number): SettledBy {
  const by = SETTLED_BY[index];
  if (!by) throw new RangeError('An unknown way to settle');
  return by;
}

/** Null for anything else the program announced. */
export function decodeNews(data: Uint8Array): RideNews | null {
  if (!equalBytes(data.slice(0, 8), EVENT_CALL)) return null;
  const known = READ.find(([m]) => equalBytes(data.slice(8, 16), m));
  if (!known) return null;
  try {
    return known[1](new Reader(data.slice(16)));
  } catch {
    return null;
  }
}
