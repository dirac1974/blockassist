import { base58, base64 } from '@scure/base';

/** A public key or an account address, as text. Always the text of exactly 32 bytes. */
export type Address = string;

export const toBase64 = (bytes: Uint8Array): string => base64.encode(bytes);
export const fromBase64 = (text: string): Uint8Array => base64.decode(text);

export function addressBytes(address: Address): Uint8Array {
  const bytes = base58.decode(address);
  if (bytes.length !== 32) throw new RangeError('An address has 32 bytes');
  return bytes;
}
export const addressOf = (bytes: Uint8Array): Address => {
  if (bytes.length !== 32) throw new RangeError('An address has 32 bytes');
  return base58.encode(bytes);
};

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

export function join(...parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

export const equalBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export function u64(value: bigint): Uint8Array {
  if (value < 0n || value >= 1n << 64n) throw new RangeError('Not an unsigned 64-bit number');
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, value, true);
  return bytes;
}

/** Reads one field after another and never past the end. */
export class Reader {
  private at = 0;
  private readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = Uint8Array.from(bytes); } // a copy: a Node Buffer would share its memory with others

  take(length: number): Uint8Array {
    if (this.at + length > this.bytes.length) throw new RangeError('The data is too short');
    this.at += length;
    return this.bytes.slice(this.at - length, this.at);
  }
  u8(): number { return this.take(1)[0]!; }
  bool(): boolean {
    const value = this.u8();
    if (value > 1) throw new RangeError('Neither yes nor no');
    return value === 1;
  }
  u32(): number { return new DataView(this.take(4).buffer).getUint32(0, true); }
  u64(): bigint { return new DataView(this.take(8).buffer).getBigUint64(0, true); }
  i64(): bigint { return new DataView(this.take(8).buffer).getBigInt64(0, true); }
  address(): Address { return addressOf(this.take(32)); }
  /** What Rust writes for an Option: one byte that says whether a value follows. */
  maybe<T>(read: () => T): T | null { return this.bool() ? read() : null; }
}
