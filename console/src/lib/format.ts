import { baseToUsd } from '@blockassist/sdk';

export const toHex = (b: Uint8Array): string => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const isZero = (b: Uint8Array): boolean => b.every((x) => x === 0);

export const usd = (base: bigint | null): string => (base === null ? 'unknown' : `${baseToUsd(base)} USDC`);

export const short = (addr: string): string => (addr.length > 12 ? `${addr.slice(0, 4)}…${addr.slice(-4)}` : addr);

export const isoTime = (secs: number): string => new Date(secs * 1000).toISOString().replace('.000Z', 'Z');

export function duration(secs: number): string {
  const s = Math.abs(Math.trunc(secs));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// JSON with bigint and PublicKey-like values (anything with toBase58) made printable.
export function printable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => {
    if (typeof v === 'bigint') return v.toString();
    if (v && typeof v === 'object' && 'toBase58' in v && typeof (v as { toBase58: unknown }).toBase58 === 'function') {
      return (v as { toBase58: () => string }).toBase58();
    }
    if (v instanceof Uint8Array) return toHex(v);
    return v;
  });
}
