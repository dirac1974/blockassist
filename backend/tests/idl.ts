import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PublicKey } from "@solana/web3.js";
import { base58 } from "@scure/base";
import type { ProgramName } from "../supabase/functions/_shared/programs.ts";
import type { TxResult } from "../supabase/functions/_shared/events.ts";

// Fixtures encoded from the committed contract IDLs (contracts/idl/*.json), never from the backend's
// own layout table, so a contract change that the backend has not followed breaks the tests.
type IdlType = string | { array: [string, number] } | { defined: { name: string } };
interface IdlField { name: string; type: IdlType }
interface IdlTypeDef { name: string; type: { kind: "struct"; fields: IdlField[] } | { kind: "enum"; variants: { name: string }[] } }
interface Named { name: string; discriminator: number[] }
export interface Idl { address: string; events: Named[]; accounts: Named[]; types: IdlTypeDef[] }

const dir = join(import.meta.dirname, "..", "..", "contracts", "idl");
const load = (p: string): Idl => JSON.parse(readFileSync(join(dir, `${p}.json`), "utf8"));
export const IDLS: Record<ProgramName, Idl> = { escrow: load("escrow"), marketplace: load("marketplace"), dispute: load("dispute") };

const typeDef = (idl: Idl, name: string): IdlTypeDef["type"] => {
  const t = idl.types.find((x) => x.name === name);
  if (!t) throw new Error(`no type ${name} in IDL`);
  return t.type;
};

export function fieldsOf(program: ProgramName, struct: string): IdlField[] {
  const t = typeDef(IDLS[program], struct);
  if (t.kind !== "struct") throw new Error(`${struct} is not a struct`);
  return t.fields;
}

export function variantsOf(program: ProgramName, name: string): string[] {
  const t = typeDef(IDLS[program], name);
  if (t.kind !== "enum") throw new Error(`${name} is not an enum`);
  return t.variants.map((v) => v.name);
}

export const enumName = (t: IdlType): string | null => (typeof t === "object" && "defined" in t ? t.defined.name : null);

const int = (bytes: number, v: bigint): Buffer => {
  const b = Buffer.alloc(bytes);
  for (let i = 0; i < bytes; i++) b[i] = Number((BigInt.asUintN(bytes * 8, v) >> BigInt(8 * i)) & 0xffn);
  return b;
};
const INT_BYTES: Record<string, number> = { u8: 1, u32: 4, u64: 8, i64: 8 };

// Values: base58 for pubkey, bigint for integers, Buffer for byte arrays, variant name for enums.
function encodeField(program: ProgramName, f: IdlField, v: unknown): Buffer {
  const { type } = f;
  if (type === "pubkey") return Buffer.from(base58.decode(v as string));
  if (type === "bool") return Buffer.from([v ? 1 : 0]);
  if (type === "string") return Buffer.concat([int(4, BigInt(Buffer.byteLength(v as string))), Buffer.from(v as string)]);
  if (typeof type === "string" && INT_BYTES[type]) return int(INT_BYTES[type], v as bigint);
  if (typeof type === "object" && "array" in type) {
    if (!Buffer.isBuffer(v) || type.array[0] !== "u8" || v.length !== type.array[1]) throw new Error(`${f.name}: need ${type.array[1]} bytes`);
    return v;
  }
  const name = enumName(type);
  if (name) {
    const i = variantsOf(program, name).indexOf(v as string);
    if (i < 0) throw new Error(`${name} has no variant ${String(v)}`);
    return Buffer.from([i]);
  }
  throw new Error(`fixture encoder: unsupported IDL type ${JSON.stringify(type)}`);
}

export type Values = Record<string, unknown>;

function encode(program: ProgramName, kind: "events" | "accounts", name: string, values: Values): Buffer {
  const head = IDLS[program][kind].find((x) => x.name === name);
  if (!head) throw new Error(`no ${kind} ${name} in the ${program} IDL`);
  const fields = fieldsOf(program, name);
  const names = fields.map((f) => f.name);
  if (names.length !== Object.keys(values).length || names.some((n) => !(n in values))) {
    throw new Error(`${name} fields are ${names.join(", ")}; got ${Object.keys(values).join(", ")}`);
  }
  return Buffer.concat([Buffer.from(head.discriminator), ...fields.map((f) => encodeField(program, f, values[f.name]))]);
}

export const encodeEvent = (program: ProgramName, name: string, values: Values): Buffer => encode(program, "events", name, values);
export const encodeAccount = (program: ProgramName, name: string, values: Values): Buffer => encode(program, "accounts", name, values);

export interface FakeIx { programId: string; accounts: string[]; data: Uint8Array }

const eventAuthority = (id: string): string =>
  PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], new PublicKey(id))[0].toBase58();

// What emit_cpi! puts in a transaction: the program calling itself with tag + event, signed by its event authority.
export function emitCpi(program: ProgramName, name: string, values: Values): FakeIx {
  const id = IDLS[program].address;
  const data = Buffer.concat([Buffer.from("e445a52e51cb9a1d", "hex"), encodeEvent(program, name, values)]);
  return { programId: id, accounts: [eventAuthority(id)], data };
}

// getTransaction (encoding "json") response with the given inner instructions, one group per top-level instruction.
export function txWith(groups: FakeIx[][], opts: { slot?: number; blockTime?: number; err?: unknown; loaded?: string[] } = {}): TxResult {
  const loaded = opts.loaded ?? [];
  const accountKeys = [...new Set(groups.flat().flatMap((ix) => [ix.programId, ...ix.accounts]))].filter((k) => !loaded.includes(k));
  const all = [...accountKeys, ...loaded];
  return {
    slot: opts.slot ?? 1,
    blockTime: opts.blockTime ?? null,
    meta: {
      err: opts.err ?? null,
      innerInstructions: groups.map((g, index) => ({
        index,
        instructions: g.map((ix) => ({
          programIdIndex: all.indexOf(ix.programId),
          accounts: ix.accounts.map((a) => all.indexOf(a)),
          data: base58.encode(ix.data),
        })),
      })),
      loadedAddresses: { writable: [], readonly: loaded },
    },
    transaction: { message: { accountKeys } },
  };
}
