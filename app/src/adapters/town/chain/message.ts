import { addressBytes, join, type Address } from './bytes';

export interface AccountUse { address: Address; signs: boolean; changes: boolean }
export interface Instruction { program: Address; accounts: readonly AccountUse[]; data: Uint8Array }

/** Solana's number format for lengths: seven bits per byte. */
function compact(value: number): Uint8Array {
  const bytes: number[] = [];
  let rest = value;
  while (rest > 0x7f) {
    bytes.push((rest & 0x7f) | 0x80);
    rest >>= 7;
  }
  return Uint8Array.of(...bytes, rest);
}

/** The bytes that everybody signs (a legacy message). `payer` pays the fee and always comes first. */
export function messageBytes(payer: Address, blockhash: string, instructions: readonly Instruction[]): Uint8Array {
  const uses = new Map<Address, AccountUse>([[payer, { address: payer, signs: true, changes: true }]]);
  const note = (use: AccountUse): void => {
    const known = uses.get(use.address);
    uses.set(use.address, { address: use.address, signs: use.signs || !!known?.signs, changes: use.changes || !!known?.changes });
  };
  for (const { accounts } of instructions) accounts.forEach(note);
  for (const { program } of instructions) note({ address: program, signs: false, changes: false });

  const all = [...uses.values()];
  const group = (signs: boolean, changes: boolean) => all.filter((u) => u.signs === signs && u.changes === changes);
  const ordered = [...group(true, true), ...group(true, false), ...group(false, true), ...group(false, false)];
  const place = new Map(ordered.map((u, i) => [u.address, i]));
  const places = (addresses: readonly Address[]): Uint8Array => Uint8Array.from(addresses, (a) => place.get(a)!);

  return join(
    Uint8Array.of(ordered.filter((u) => u.signs).length, group(true, false).length, group(false, false).length),
    compact(ordered.length), ...ordered.map((u) => addressBytes(u.address)),
    addressBytes(blockhash),
    compact(instructions.length),
    ...instructions.map(({ program, accounts, data }) => join(
      places([program]), compact(accounts.length), places(accounts.map((a) => a.address)), compact(data.length), data,
    )),
  );
}
