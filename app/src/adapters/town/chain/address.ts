import { Point } from '@noble/ed25519';
import { sha256 } from '@noble/hashes/sha2.js';
import { addressBytes, addressOf, join, utf8, type Address } from './bytes';

const PROGRAM_ADDRESS = utf8('ProgramDerivedAddress');

function isPublicKey(bytes: Uint8Array): boolean {
  try {
    Point.fromBytes(bytes, true); // the lenient reading, as the chain does it
    return true;
  } catch {
    return false;
  }
}

/** The account a program keeps under these seeds: the first candidate that nobody can have a key for. */
export function programAddress(program: Address, seeds: readonly Uint8Array[]): Address {
  for (let bump = 255; bump >= 0; bump -= 1) {
    const found = sha256(join(...seeds, Uint8Array.of(bump), addressBytes(program), PROGRAM_ADDRESS));
    if (!isPublicKey(found)) return addressOf(found);
  }
  throw new RangeError('No address for these seeds');
}
