import type { SupabaseClient } from '@supabase/supabase-js';
import { manifestHash, sha256Hex } from '../lib/hash';

export const EVIDENCE_BUCKET = 'evidence';
export const EVIDENCE_MAX_BYTES = 20 * 1024 * 1024;
export const EVIDENCE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/heic', 'application/pdf'] as const;
export type EvidenceMime = (typeof EVIDENCE_MIME_TYPES)[number];

export type EvidenceFile = { bytes: Uint8Array; mimeType: string };

export function evidencePath(orderUuid: string, uploaderId: string, fileSha256: string): string {
  return `${orderUuid}/${uploaderId}/${fileSha256.toLowerCase()}`;
}

function checkFile(f: EvidenceFile): EvidenceMime {
  if (!(EVIDENCE_MIME_TYPES as readonly string[]).includes(f.mimeType)) throw new Error(`unsupported file type ${f.mimeType}`);
  if (f.bytes.length === 0 || f.bytes.length > EVIDENCE_MAX_BYTES) throw new Error('file must be 1 byte to 20 MiB');
  return f.mimeType as EvidenceMime;
}

const isDuplicate = (e: { message?: string; statusCode?: string; code?: string } | null): boolean =>
  !!e && (e.code === '23505' || e.statusCode === '409' || /exists|duplicate/i.test(e.message ?? ''));

// Uploads each file to evidence/<order uuid>/<uploader>/<sha256> and records it in evidence_objects.
// Returns the manifest hash to put on-chain (mark_delivered / submit_evidence). Re-uploading the same
// file is a no-op, so a retry after a failed transaction gives the same hash.
export async function uploadEvidence(
  db: SupabaseClient,
  p: { orderUuid: string; uploaderId: string; kind: 'deliverable' | 'dispute'; files: EvidenceFile[] },
): Promise<{ fileSha256s: string[]; manifestHash: Uint8Array }> {
  if (p.files.length === 0) throw new Error('add at least one photo');
  const fileSha256s: string[] = [];
  for (const f of p.files) {
    const mime = checkFile(f);
    const sha = sha256Hex(f.bytes);
    const path = evidencePath(p.orderUuid, p.uploaderId, sha);
    const body = f.bytes.buffer.slice(f.bytes.byteOffset, f.bytes.byteOffset + f.bytes.byteLength) as ArrayBuffer;
    const up = await db.storage.from(EVIDENCE_BUCKET).upload(path, body, { contentType: mime, upsert: false });
    if (up.error && !isDuplicate(up.error as { message?: string; statusCode?: string })) {
      throw new Error(`upload failed: ${up.error.message}`);
    }
    const ins = await db.from('evidence_objects').insert({
      order_uuid: p.orderUuid,
      kind: p.kind,
      storage_path: path,
      sha256: sha,
      size_bytes: f.bytes.length,
      mime_type: mime,
    });
    if (ins.error && !isDuplicate(ins.error)) throw new Error(`could not record evidence: ${ins.error.message}`);
    fileSha256s.push(sha);
  }
  return { fileSha256s, manifestHash: manifestHash(fileSha256s) };
}
