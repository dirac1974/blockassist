import { sha256 } from '@noble/hashes/sha2.js';
import { addressBytes, join, u64, utf8, type Address } from './bytes';
import type { AccountUse, Instruction } from './message';
import { RIDES, RIDES_CONFIG, RIDES_EVENTS, SYSTEM, TOKEN, TOKEN_ACCOUNTS, dollarsAddress, rideAddress } from './programs';

// The calls of the rides program that a person signs. Checked against contracts/idl/rides.json and the SDK in the tests.

const BASE_UNITS_PER_CENT = 10_000n;
export const toUnits = (cents: number): bigint => {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new RangeError('Not an amount in cents');
  return BigInt(cents) * BASE_UNITS_PER_CENT;
};
export function toCents(units: bigint): number {
  if (units % BASE_UNITS_PER_CENT !== 0n) throw new RangeError('Not whole cents');
  return Number(units / BASE_UNITS_PER_CENT);
}

const reads = (address: Address): AccountUse => ({ address, signs: false, changes: false });
const changes = (address: Address): AccountUse => ({ address, signs: false, changes: true });
const signs = (address: Address): AccountUse => ({ address, signs: true, changes: false });

const call = (name: string, accounts: AccountUse[], ...args: Uint8Array[]): Instruction => ({
  program: RIDES,
  accounts: [...accounts, reads(RIDES_EVENTS), reads(RIDES)],
  data: join(sha256(utf8(`global:${name}`)).slice(0, 8), ...args),
});

export interface Booking {
  payer: Address; // pays the rent, never the fare
  rider: Address;
  driver: Address;
  mint: Address;
  rideId: Uint8Array;
  fareCents: number;
  termsHash: Uint8Array;
}

export function bookRide({ payer, rider, driver, mint, rideId, fareCents, termsHash }: Booking): Instruction {
  if (termsHash.length !== 32) throw new RangeError('A hash has 32 bytes');
  const ride = rideAddress(rider, rideId);
  return call('book_ride', [
    { address: payer, signs: true, changes: true }, signs(rider), reads(RIDES_CONFIG), changes(ride), reads(mint),
    changes(dollarsAddress(mint, rider)), changes(dollarsAddress(mint, ride)), reads(SYSTEM), reads(TOKEN), reads(TOKEN_ACCOUNTS),
  ], rideId, addressBytes(driver), u64(toUnits(fareCents)), termsHash);
}

/** What one of the two people on a ride can do to it. */
export type RideCall =
  | { call: 'accept_ride'; fareCents: number; termsHash: Uint8Array }
  | { call: 'cancel_ride' | 'mark_arrived' | 'start_trip' | 'end_trip' | 'confirm' | 'concede' | 'ask_panel' }
  | { call: 'open_dispute' | 'make_offer' | 'accept_offer'; cents: number };

export function rideCall(signer: Address, ride: Address, what: RideCall): Instruction {
  const accounts = [signs(signer), changes(ride)];
  switch (what.call) {
    case 'accept_ride': return call(what.call, accounts, u64(toUnits(what.fareCents)), what.termsHash);
    case 'open_dispute': case 'make_offer': case 'accept_offer': return call(what.call, accounts, u64(toUnits(what.cents)));
    default: return call(what.call, accounts);
  }
}
