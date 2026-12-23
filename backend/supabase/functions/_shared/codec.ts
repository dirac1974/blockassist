import { base58, base64, hex } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";

export const toHex = (b: Uint8Array): string => hex.encode(b);
export const fromHex = (s: string): Uint8Array => hex.decode(s);
export const toB58 = (b: Uint8Array): string => base58.encode(b);
export const fromB58 = (s: string): Uint8Array => base58.decode(s);
export const fromB64 = (s: string): Uint8Array => base64.decode(s);
export const toB64 = (b: Uint8Array): string => base64.encode(b);
export const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

export function sha256Hex(data: Uint8Array): string {
  return toHex(sha256(data));
}

// Anchor discriminators: sha256("<namespace>:<Name>")[0..8].
export function discriminator(namespace: "event" | "account" | "global", name: string): Uint8Array {
  return sha256(utf8(`${namespace}:${name}`)).slice(0, 8);
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export class BorshReader {
  private view: DataView;
  offset = 0;
  constructor(private buf: Uint8Array) {
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  // Every byte consumed? Left-over bytes mean the layout read is older than the data.
  get done(): boolean {
    return this.offset === this.buf.length;
  }
  private need(n: number): void {
    if (this.offset + n > this.buf.length) throw new Error(`borsh: out of range at ${this.offset}+${n}`);
  }
  u8(): number {
    this.need(1);
    return this.buf[this.offset++];
  }
  bool(): boolean {
    const v = this.u8();
    if (v > 1) throw new Error(`borsh: bad bool ${v}`);
    return v === 1;
  }
  u32(): number {
    this.need(4);
    const v = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return v;
  }
  u64(): string {
    this.need(8);
    const v = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return v.toString();
  }
  i64(): number {
    this.need(8);
    const v = this.view.getBigInt64(this.offset, true);
    this.offset += 8;
    return Number(v);
  }
  bytes(n: number): Uint8Array {
    this.need(n);
    const v = this.buf.slice(this.offset, this.offset + n);
    this.offset += n;
    return v;
  }
  hex32(): string {
    return toHex(this.bytes(32));
  }
  pubkey(): string {
    return toB58(this.bytes(32));
  }
  string(): string {
    const n = this.u32();
    return new TextDecoder().decode(this.bytes(n));
  }
}
