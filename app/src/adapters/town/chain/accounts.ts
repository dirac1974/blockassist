import { sha256 } from '@noble/hashes/sha2.js';
import { Reader, equalBytes, utf8, type Address } from './bytes';
import { RIDES, TOKEN } from './programs';
import { toCents } from './rides';

/** An account as the town hands it over. */
export interface RawAccount { owner: Address; data: Uint8Array }

export type ChainState = 'booked' | 'on_the_way' | 'arrived' | 'in_trip' | 'ended' | 'agreeing' | 'panel' | 'settled' | 'cancelled';
/** In the order of the program's enum. */
export const CHAIN_STATES: readonly ChainState[] = ['booked', 'on_the_way', 'arrived', 'in_trip', 'ended', 'agreeing', 'panel', 'settled', 'cancelled'];

/** Times in seconds of the chain's clock, null until that step happened. Money in cents. */
export interface ChainRide {
  rider: Address;
  driver: Address;
  payer: Address;
  rideId: Uint8Array;
  termsHash: Uint8Array;
  mint: Address;
  fareCents: number;
  state: ChainState;
  bookedAt: number;
  acceptedAt: number | null;
  arrivedAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  endedByTimeout: boolean;
  disputedAt: number | null;
  settledAt: number | null;
  riderOfferCents: number | null;
  driverOfferCents: number | null;
  highestDriverOfferCents: number | null;
  riderDueCents: number; // still to be paid out
  driverDueCents: number;
}

/** The town showed something that is not what it should be. Nothing may be done on the strength of it. */
export class NotGenuine extends Error {}

const RIDE_MARK = sha256(utf8('account:Ride')).slice(0, 8);
const LAYOUT = 1;

/** Reads a ride from its raw bytes. Throws NotGenuine unless it is an account of the rides program in the known layout. */
export function decodeRide({ owner, data }: RawAccount): ChainRide {
  if (owner !== RIDES) throw new NotGenuine('Not an account of the rides program');
  try {
    const r = new Reader(data);
    if (!equalBytes(r.take(8), RIDE_MARK)) throw new RangeError('Not a ride');
    if (r.u8() !== LAYOUT) throw new RangeError('A layout this app does not know');
    const time = (): number | null => Number(r.i64()) || null;
    const cents = (): number => toCents(r.u64());
    return {
      rider: r.address(), driver: r.address(), payer: r.address(), rideId: r.take(32), termsHash: r.take(32), mint: r.address(),
      fareCents: cents(), state: stateAt(r.u8()), bookedAt: Number(r.i64()),
      acceptedAt: time(), arrivedAt: time(), startedAt: time(), endedAt: time(), endedByTimeout: r.bool(), disputedAt: time(), settledAt: time(),
      riderOfferCents: r.maybe(cents), driverOfferCents: r.maybe(cents), highestDriverOfferCents: r.maybe(cents),
      riderDueCents: cents(), driverDueCents: cents(),
    };
  } catch (error) {
    throw new NotGenuine('Not a ride that can be read', { cause: error });
  }
}

export function stateAt(index: number): ChainState {
  const state = CHAIN_STATES[index];
  if (!state) throw new RangeError('An unknown state');
  return state;
}

/** The dollars in a token account, in cents. It must be this owner's account for this mint; `owner` can be a ride. */
export function decodeDollars(account: RawAccount, mint: Address, owner: Address): number {
  if (account.owner !== TOKEN || account.data.length !== 165) throw new NotGenuine('Not a money account');
  const r = new Reader(account.data);
  if (r.address() !== mint || r.address() !== owner) throw new NotGenuine('The money account of somebody else');
  return toCents(r.u64());
}
