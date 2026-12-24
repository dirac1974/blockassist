// Byte layouts shared by the draw and the lists, as the program hashes them.

export const text = (s: string): Uint8Array => new TextEncoder().encode(s);
export const join = (...parts: Uint8Array[]): Uint8Array => Uint8Array.from(parts.flatMap((part) => [...part]));

export function littleEndian(size: 4 | 8, value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigInt64(0, value, true);
  return out.subarray(0, size);
}
