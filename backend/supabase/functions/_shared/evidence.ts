import { sha256Hex, utf8 } from "./codec.ts";

export const MANIFEST_PREFIX = "blockassist-evidence-v1";

// The 32-byte hash written on-chain (mark_delivered deliverable_hash, dispute submit_evidence) is the
// sha256 of this manifest: prefix line, then the sorted, de-duplicated lowercase sha256 of each file.
export function manifestHash(fileSha256s: string[]): string {
  if (fileSha256s.length === 0) throw new Error("manifest needs at least one file");
  const norm = [...new Set(fileSha256s.map((h) => h.toLowerCase()))].sort();
  for (const h of norm) if (!/^[0-9a-f]{64}$/.test(h)) throw new Error(`not a sha256 hex: ${h}`);
  return sha256Hex(utf8([MANIFEST_PREFIX, ...norm].join("\n")));
}

export function evidencePath(orderId: string, uploaderId: string, fileSha256: string): string {
  return `${orderId}/${uploaderId}/${fileSha256.toLowerCase()}`;
}
