// What may be deployed where, and which program ID is referenced without a program behind it.
// deploy-programs.sh repeats LOCALNET_ONLY and PUBLIC_GENESIS; test/deploy-programs.spec.ts keeps them equal.

export interface ReservedId {
  id: string;
  reason: string;
}

// `<NAME>_PROGRAM_ID` constants that intentionally name no program in contracts/programs. Name and
// value must both match, so any other unknown ID still fails the check.
export const RESERVED_IDS: Readonly<Record<string, ReservedId>> = {
  jury: {
    id: '11111111111111111111111111111111',
    reason:
      'rides::JURY_PROGRAM_ID, the only program that could sign a ride verdict. It is the system program, which never signs for its own ' +
      'addresses, so nobody can. The owner has not signed docs/dispute/jury-spec.md section 13',
  },
};

export const RESERVED_WARNING =
  'no jury program exists: a ride dispute that the two sides do not end themselves goes to the driver after 7 days, less the highest refund the driver offered. ' +
  'rides must not be deployed to any cluster but localnet until the owner decides on the jury';

export const LOCALNET_ONLY: readonly string[] = ['rides'];

export const PUBLIC_GENESIS: readonly string[] = [
  '5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d', // mainnet-beta
  'EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG', // devnet
  '4uhcVJyU9pJkvQyS88uRDiswHXSCkY3zQawwpTk2NsNY', // testnet
];

// A loopback URL can be a tunnel to a public cluster, so the genesis hash decides as well.
export function isLocalnet(url: string, genesisHash: string): boolean {
  return isLoopback(url) && genesisHash !== '' && !PUBLIC_GENESIS.includes(genesisHash);
}

function isLoopback(url: string): boolean {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
