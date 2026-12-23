// Where each public key sits in a program's Config account, read from the committed IDL. CI's IDL
// drift check keeps contracts/idl equal to a fresh build, so these offsets follow the programs.

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";

export const PROGRAMS = ["escrow", "marketplace", "collateral", "dispute", "registry", "rides"] as const;
export type ProgramName = (typeof PROGRAMS)[number];

interface IdlType {
  name: string;
  type: { fields?: { name: string; type: unknown }[] };
}

export interface ConfigLayout {
  accountName: string;
  discriminator: Buffer;
  /** Byte offset of each public key field, by IDL field name. */
  keys: Record<string, number>;
  pausedOffset: number;
}

// Compiled to scripts/ops/dist.
export const IDL_DIR = join(__dirname, "..", "..", "..", "contracts", "idl");

export const discriminator = (name: string): Buffer => createHash("sha256").update(name).digest().subarray(0, 8);

/** Undefined for a program without a config (registry). */
export function configLayout(program: ProgramName): ConfigLayout | undefined {
  const idl = JSON.parse(readFileSync(join(IDL_DIR, `${program}.json`), "utf8")) as { types?: IdlType[] };
  const config = idl.types?.find((t) => t.name.toLowerCase() === `${program}config`);
  if (!config?.type.fields) return undefined;
  const sizes: Record<string, number> = { pubkey: 32, bool: 1, u8: 1 };
  const keys: Record<string, number> = {};
  let pausedOffset = -1;
  let offset = 8;
  for (const field of config.type.fields) {
    const size = sizes[String(field.type)];
    if (!size) throw new Error(`${config.name}.${field.name}: unsupported type ${JSON.stringify(field.type)}`);
    if (field.type === "pubkey") keys[field.name] = offset;
    if (field.name === "paused") pausedOffset = offset;
    offset += size;
  }
  if (pausedOffset < 0) throw new Error(`${config.name} has no paused field`);
  return { accountName: config.name, discriminator: discriminator(`account:${config.name}`), keys, pausedOffset };
}

export function readKey(data: Buffer, offset: number): PublicKey {
  return new PublicKey(data.subarray(offset, offset + 32));
}
