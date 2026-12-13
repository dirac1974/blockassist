import { toHex } from './format';

// Same manifest as backend/supabase/functions/_shared/evidence.ts: the 32-byte hash committed on-chain
// (submit_evidence, mark_delivered) is sha256 of the prefix line plus the sorted, de-duplicated
// lowercase sha256 of each file, joined by "\n".
export const MANIFEST_PREFIX = 'blockassist-evidence-v1';
const HEX32 = /^[0-9a-f]{64}$/;

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('WebCrypto (crypto.subtle) is not available; open the console over https or localhost');
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return toHex(new Uint8Array(await subtle.digest('SHA-256', copy.buffer)));
}

export async function manifestHash(fileSha256s: readonly string[]): Promise<string> {
  if (fileSha256s.length === 0) throw new Error('manifest needs at least one file');
  const norm = [...new Set(fileSha256s.map((h) => h.toLowerCase()))].sort();
  for (const h of norm) if (!HEX32.test(h)) throw new Error(`not a sha256 hex: ${h}`);
  return sha256Hex(new TextEncoder().encode([MANIFEST_PREFIX, ...norm].join('\n')));
}

export type Side = 'customer' | 'assistant' | 'unknown';

export interface EvidenceFile {
  id: string;
  side: Side;
  kind: 'deliverable' | 'dispute';
  storagePath: string;
  // sha256 recorded at upload (evidence_objects.sha256, also the last path segment).
  recordedSha256: string;
  sizeBytes: number;
  mimeType: string;
  createdAt: string;
}

export type FileCheck =
  | { status: 'match'; actualSha256: string }
  | { status: 'mismatch'; actualSha256: string; why: string }
  | { status: 'error'; why: string };

export async function verifyFile(file: EvidenceFile, bytes: Uint8Array): Promise<FileCheck> {
  const actual = await sha256Hex(bytes);
  const expected = file.recordedSha256.toLowerCase();
  const pathHash = file.storagePath.split('/').pop()?.toLowerCase();
  if (actual !== expected) return { status: 'mismatch', actualSha256: actual, why: 'file bytes do not hash to the recorded sha256' };
  if (pathHash !== expected) return { status: 'mismatch', actualSha256: actual, why: 'storage path hash differs from the recorded sha256' };
  if (bytes.byteLength !== file.sizeBytes) return { status: 'mismatch', actualSha256: actual, why: `size ${bytes.byteLength} differs from recorded ${file.sizeBytes}` };
  return { status: 'match', actualSha256: actual };
}

export type ManifestCheck =
  | { status: 'match'; manifest: string; onChain: string }
  | { status: 'mismatch'; manifest: string | null; onChain: string | null; why: string }
  | { status: 'none' };

// Recomputes one side's manifest from the files that verified and compares it with the on-chain hash.
// Any file that failed verification makes the side a mismatch: the mediator must not rely on it.
export async function verifySide(
  files: readonly EvidenceFile[],
  checks: ReadonlyMap<string, FileCheck>,
  onChain: string | null,
): Promise<ManifestCheck> {
  if (files.length === 0 && onChain === null) return { status: 'none' };
  if (files.length === 0) return { status: 'mismatch', manifest: null, onChain, why: 'hash committed on-chain but no files are stored' };
  const bad = files.filter((f) => checks.get(f.id)?.status !== 'match');
  const manifest = await manifestHash(files.map((f) => f.recordedSha256));
  if (onChain === null) return { status: 'mismatch', manifest, onChain, why: 'files stored but no hash committed on-chain' };
  if (bad.length > 0) return { status: 'mismatch', manifest, onChain, why: `${bad.length} file(s) not verified` };
  if (manifest !== onChain.toLowerCase()) {
    return { status: 'mismatch', manifest, onChain, why: 'manifest of the stored files differs from the on-chain hash' };
  }
  return { status: 'match', manifest, onChain };
}
