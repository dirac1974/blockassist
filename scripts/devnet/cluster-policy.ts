// What may be deployed where, and which program ID is referenced without a program behind it.
// deploy-programs.sh repeats LOCALNET_ONLY and the jury ID; test/deploy-programs.spec.ts keeps them equal.

export interface ReservedId {
  id: string;
  reason: string;
}

// `<NAME>_PROGRAM_ID` constants that intentionally name no program in contracts/programs. Name and
// value must both match, so any other unknown ID still fails the check.
export const RESERVED_IDS: Readonly<Record<string, ReservedId>> = {
  jury: {
    id: 'kCAUevGzgNKebLVZJHBbFZJHWZAh3r6BqU7HBo9cYcZ',
    reason:
      'rides::JURY_PROGRAM_ID, the only program that can sign a ride verdict. No jury program exists and nobody holds a key for this ID; ' +
      'the owner has not signed docs/dispute/jury-spec.md section 13',
  },
};

export const RESERVED_WARNING =
  'whoever deploys a program at a reserved ID decides every ride dispute and can send a disputed fare to either side. ' +
  'rides must not be deployed to any cluster but localnet until the owner decides on the jury';

export const LOCALNET_ONLY: readonly string[] = ['rides'];

export function isLocalRpc(url: string): boolean {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return false;
  }
}
