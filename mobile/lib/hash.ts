import { sha256 as nobleSha256 } from '@noble/hashes/sha2';
import { bytesToHex } from './base58';

export const MANIFEST_PREFIX = 'blockassist-evidence-v1';

export function sha256(data: Uint8Array | string): Uint8Array {
  return nobleSha256(typeof data === 'string' ? new TextEncoder().encode(data) : data);
}

export const sha256Hex = (data: Uint8Array | string): string => bytesToHex(sha256(data));

// Stable JSON: object keys sorted at every level, no whitespace. sha256 of this is the on-chain
// order_hash / terms_hash for the off-chain content (backend.md section 9).
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'bigint') return JSON.stringify(value.toString());
    if (value === undefined) return 'null';
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

// Same algorithm as backend/supabase/functions/_shared/evidence.ts and the mediator console:
// sha256("blockassist-evidence-v1\n" + sorted, de-duplicated lowercase file sha256s joined by "\n").
export function manifestHash(fileSha256s: string[]): Uint8Array {
  if (fileSha256s.length === 0) throw new Error('manifest needs at least one file');
  const norm = [...new Set(fileSha256s.map((h) => h.toLowerCase()))].sort();
  for (const h of norm) if (!/^[0-9a-f]{64}$/.test(h)) throw new Error(`not a sha256 hex: ${h}`);
  return sha256([MANIFEST_PREFIX, ...norm].join('\n'));
}
