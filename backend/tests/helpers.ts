import { createHash } from "node:crypto";
import { base58 } from "@scure/base";

// Independent encoder (node:crypto, not the code under test) for building fixtures.
export function disc(ns: string, name: string): Buffer {
  return createHash("sha256").update(`${ns}:${name}`).digest().subarray(0, 8);
}

export class Writer {
  parts: Buffer[] = [];
  u8(v: number): this { this.parts.push(Buffer.from([v])); return this; }
  bool(v: boolean): this { return this.u8(v ? 1 : 0); }
  u32(v: number): this { const b = Buffer.alloc(4); b.writeUInt32LE(v); this.parts.push(b); return this; }
  u64(v: bigint): this { const b = Buffer.alloc(8); b.writeBigUInt64LE(v); this.parts.push(b); return this; }
  i64(v: bigint): this { const b = Buffer.alloc(8); b.writeBigInt64LE(v); this.parts.push(b); return this; }
  raw(b: Uint8Array): this { this.parts.push(Buffer.from(b)); return this; }
  key(b58: string): this { return this.raw(base58.decode(b58)); }
  str(s: string): this { const b = Buffer.from(s, "utf8"); return this.u32(b.length).raw(b); }
  build(): Buffer { return Buffer.concat(this.parts); }
}

export function eventLine(name: string, body: Writer): string {
  return `Program data: ${Buffer.concat([disc("event", name), body.build()]).toString("base64")}`;
}

export const STATE = { initialized: 0, funded: 1, in_progress: 2, awaiting_acceptance: 3, completed: 4, disputed: 5, refunded: 6, cancelled: 7 };
