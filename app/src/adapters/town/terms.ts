import type { Needs, Place } from '@blockassist/core';
import { sha256 } from '@noble/hashes/sha2.js';
import { join, utf8, type Address } from './chain/bytes';

/** What rider and driver agree on. Only a salted hash of it goes on-chain; the words travel from phone to phone. */
export interface Terms {
  fareCents: number;
  rider: Address;
  driver: Address;
  pickup: Place;
  dropoff: Place;
  meters: number;
  seconds: number;
  needs: Needs;
  pickupMinutes: number;
}

const spot = ({ at, name, detail }: Place): unknown[] => [at[0], at[1], name, detail];

/** The one text for these terms: a list in a fixed order, so that both phones hash the same bytes. */
export const termsText = (t: Terms): string => JSON.stringify([
  'blockassist terms 1', t.fareCents, t.driver, t.rider, spot(t.pickup), spot(t.dropoff), t.meters, t.seconds,
  [t.needs.wheelchair, t.needs.walker, t.needs.doorHelp, t.needs.serviceAnimal], t.pickupMinutes,
]);

/** `salt` is 32 random bytes. Without it, an address or a name could be guessed from the hash. */
export function termsHash(salt: Uint8Array, terms: Terms): Uint8Array {
  if (salt.length !== 32) throw new RangeError('The salt has 32 bytes');
  return sha256(join(salt, utf8(termsText(terms))));
}
