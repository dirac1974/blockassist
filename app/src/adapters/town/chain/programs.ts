import { programAddress } from './address';
import { addressBytes, utf8, type Address } from './bytes';

// Written down here on purpose, and compared with what the town says. The program names are those of contracts/idl.
export const RIDES: Address = 'kCG8Utmwj5MosjYfAB4BdDM8LkgxTz2PAWtmm1c5bQq';
export const JURY: Address = 'kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ';
export const SYSTEM: Address = '11111111111111111111111111111111';
export const TOKEN: Address = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const TOKEN_ACCOUNTS: Address = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

export const RIDES_CONFIG = programAddress(RIDES, [utf8('config')]);
export const RIDES_EVENTS = programAddress(RIDES, [utf8('__event_authority')]);

export function rideAddress(rider: Address, rideId: Uint8Array): Address {
  if (rideId.length !== 32) throw new RangeError('A ride number has 32 bytes');
  return programAddress(RIDES, [utf8('ride'), addressBytes(rider), rideId]);
}

/** Where `owner` keeps its dollars. For a ride that is the held fare. */
export const dollarsAddress = (mint: Address, owner: Address): Address =>
  programAddress(TOKEN_ACCOUNTS, [addressBytes(owner), addressBytes(TOKEN), addressBytes(mint)]);
