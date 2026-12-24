// What may be deployed where. deploy-programs.sh and deploy-devnet.yml repeat LOCALNET_ONLY, and the
// first one PUBLIC_GENESIS; test/deploy-programs.spec.ts keeps them equal.

export const LOCALNET_ONLY: readonly string[] = ['rides', 'jury'];

// What must exist before a ride program may leave localnet (docs/decisions/DECISIONS.md, 2026-12-23).
// null: it does not exist. Otherwise the spec file in contracts/tests with a suite of exactly that
// name. LIMIT: the check sees that such a suite is there and not skipped, not that it proves
// anything.
//
// The last entry has no suite and stays null: draw and lists do not lift the block by themselves. It
// goes only after the owner has written the decision into docs/decisions/DECISIONS.md.
export type Safeguards = Readonly<Record<string, string | null>>;
export const RIDE_SAFEGUARDS: Safeguards = {
  'a random draw of the reviewers': 'contracts/tests/draw.spec.ts',
  'two signatures and slow changes for the lists of reviewers': 'contracts/tests/lists.spec.ts',
  "the owner's decision to lift this block": null,
};

export const RIDE_WARNING =
  'whoever holds the keys of the jury operator and approver fills the lists that reviewers are drawn from, and so decides ride disputes. ' +
  'rides and jury must not be deployed to any cluster but localnet until these exist: ' +
  Object.entries(RIDE_SAFEGUARDS).flatMap(([name, suite]) => (suite === null ? [name] : [])).join(', ');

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
