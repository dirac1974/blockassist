import type { Role } from '@blockassist/core';
import type { Sent } from '../../../../town/protocol';
import type { ChainRide } from './chain/accounts';
import { fromBase64, type Address } from './chain/bytes';
import { messageBytes, type Instruction } from './chain/message';
import { RIDES, TOKEN } from './chain/programs';
import { bookRide, rideCall } from './chain/rides';
import { genesisOf } from './genuine';
import { termsHash } from './terms';
import type { Entry, Part, SavedCall } from './world';

/**
 * The bytes to sign, built here from what this person has seen and agreed to. Nothing in them comes from the town but
 * its payer, its mint and the blockhash.
 */
export function messageFor(entry: Entry, call: SavedCall, { number, genesis, mint, payer }: NonNullable<Part['town']>, me: Address, blockhash: string): Uint8Array {
  if (genesis !== genesisOf(number)) throw new Error('Another network');
  return messageBytes(payer, blockhash, [instructionFor(entry, call, mint, payer, me)]);
}

/** One call of a neighbor. The same network check, and the payer is nothing but the payer. */
export function messageOf(instruction: Instruction, { number, genesis, payer }: NonNullable<Part['town']>, blockhash: string): Uint8Array {
  if (genesis !== genesisOf(number)) throw new Error('Another network');
  return messageBytes(payer, blockhash, [instruction]);
}

function instructionFor({ id, side, terms, salt, rideId }: Entry, call: SavedCall, mint: Address, payer: Address, me: Address): Instruction {
  if (terms[side] !== me) throw new Error('A ride of somebody else');
  const { fareCents, rider, driver } = terms;
  const hash = (): Uint8Array => termsHash(fromBase64(salt), terms);
  switch (call.call) {
    case 'book_ride': return bookRide({ payer, rider, driver, mint, rideId: fromBase64(rideId), fareCents, termsHash: hash() });
    case 'accept_ride': return rideCall(me, id, { call: call.call, fareCents, termsHash: hash() });
    default: return rideCall(me, id, call);
  }
}

/** The step has happened, whoever told us and however often it was sent. */
export function isDone(ride: ChainRide | null, call: SavedCall, side: Role): boolean {
  if (!ride) return false;
  switch (call.call) {
    case 'book_ride': return true;
    case 'accept_ride': return ride.acceptedAt !== null;
    case 'mark_arrived': return ride.arrivedAt !== null;
    case 'start_trip': return ride.startedAt !== null;
    case 'end_trip': return ride.endedAt !== null;
    case 'cancel_ride': return ride.state === 'cancelled';
    case 'open_dispute': return ride.disputedAt !== null;
    case 'ask_panel': return ride.state === 'panel' || ride.state === 'settled';
    case 'make_offer': return (side === 'rider' ? ride.riderOfferCents : ride.driverOfferCents) === call.cents;
    case 'confirm': case 'accept_offer': case 'concede': return ride.state === 'settled';
  }
}

const BY_NUMBER: Record<number, string> = { 6001: 'wrong_person', 6003: 'too_early', 6006: 'invalid_amount', 6007: 'offer_changed' };

/** What to tell the screens when the program has said no. */
export function refusal({ program, error }: Extract<Sent, { sent: 'refused' }>): string {
  if (program === TOKEN && error === 1) return 'not_enough_money';
  return (program === RIDES && error !== null && BY_NUMBER[error]) || 'not_allowed_now';
}
