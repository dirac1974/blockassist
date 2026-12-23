import type { SupabaseClient } from '@supabase/supabase-js';
import { useState } from 'react';
import { downloadEvidence } from '../lib/backend';
import { verifyFile, verifySide, type EvidenceFile, type FileCheck, type ManifestCheck } from '../lib/evidence';
import { short } from '../lib/format';

export interface SideHashes {
  customer: string | null;
  assistant: string | null;
  deliverable: string | null;
}

export interface EvidenceResult {
  files: Map<string, FileCheck>;
  sides: Record<'customer' | 'assistant' | 'deliverable', ManifestCheck>;
}

// Downloads every file, hashes it, then recomputes each side's manifest against the on-chain hash.
export async function verifyAll(
  files: readonly EvidenceFile[],
  onChain: SideHashes,
  download: (path: string) => Promise<Uint8Array>,
): Promise<EvidenceResult> {
  const checks = new Map<string, FileCheck>();
  for (const f of files) {
    try {
      checks.set(f.id, await verifyFile(f, await download(f.storagePath)));
    } catch (e) {
      checks.set(f.id, { status: 'error', why: (e as Error).message });
    }
  }
  const pick = (side: 'customer' | 'assistant') => files.filter((f) => f.kind === 'dispute' && f.side === side);
  // deliverable_hash is committed by the assistant (mark_delivered)
  const deliverables = files.filter((f) => f.kind === 'deliverable' && f.side === 'assistant');
  return {
    files: checks,
    sides: {
      customer: await verifySide(pick('customer'), checks, onChain.customer),
      assistant: await verifySide(pick('assistant'), checks, onChain.assistant),
      deliverable: await verifySide(deliverables, checks, onChain.deliverable),
    },
  };
}

export function hasMismatch(r: EvidenceResult | null): boolean {
  if (!r) return false;
  return [...r.files.values()].some((c) => c.status !== 'match') || Object.values(r.sides).some((s) => s.status === 'mismatch');
}

export function summarize(r: EvidenceResult | null): Record<string, string> {
  if (!r) return { verified: 'not run' };
  return Object.fromEntries(Object.entries(r.sides).map(([k, v]) => [k, v.status]));
}

function SideLine({ label, check }: { label: string; check: ManifestCheck }) {
  if (check.status === 'none') return <li>{label}: nothing submitted</li>;
  if (check.status === 'match') return <li className="match">{label}: MATCH — manifest {short(check.manifest)} equals on-chain hash</li>;
  return (
    <li className="mismatch">
      {label}: MISMATCH — {check.why} (manifest {check.manifest ? short(check.manifest) : 'none'}, on-chain {check.onChain ? short(check.onChain) : 'none'})
    </li>
  );
}

export function EvidencePanel({
  sb,
  files,
  onChain,
  result,
  onResult,
}: {
  sb: SupabaseClient | null;
  files: EvidenceFile[];
  onChain: SideHashes;
  result: EvidenceResult | null;
  onResult: (r: EvidenceResult) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    if (!sb) return;
    setBusy(true);
    setErr(null);
    try {
      onResult(await verifyAll(files, onChain, (p) => downloadEvidence(sb, p)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section>
      <h3>Evidence</h3>
      <p className="muted">
        On-chain: customer {onChain.customer ? short(onChain.customer) : 'none'}, assistant {onChain.assistant ? short(onChain.assistant) : 'none'}, deliverable{' '}
        {onChain.deliverable ? short(onChain.deliverable) : 'none'}
      </p>
      <button onClick={run} disabled={!sb || busy || files.length === 0}>{busy ? 'Verifying…' : 'Download and verify all'}</button>
      {!sb && <p className="muted">Sign in to Supabase to read evidence files.</p>}
      {err && <p className="error">{err}</p>}
      {result && (
        <ul className={hasMismatch(result) ? 'verdict bad' : 'verdict good'} aria-label="evidence verdict">
          <SideLine label="Customer evidence" check={result.sides.customer} />
          <SideLine label="Assistant evidence" check={result.sides.assistant} />
          <SideLine label="Deliverable" check={result.sides.deliverable} />
        </ul>
      )}
      <table>
        <thead>
          <tr><th>Side</th><th>Kind</th><th>Type</th><th>Size</th><th>sha256</th><th>Check</th></tr>
        </thead>
        <tbody>
          {files.map((f) => {
            const c = result?.files.get(f.id);
            return (
              <tr key={f.id}>
                <td>{f.side}</td>
                <td>{f.kind}</td>
                <td>{f.mimeType}</td>
                <td>{f.sizeBytes}</td>
                <td><code>{short(f.recordedSha256)}</code></td>
                <td className={c?.status === 'match' ? 'match' : c ? 'mismatch' : ''}>
                  {!c ? '–' : c.status === 'match' ? 'MATCH' : c.status === 'mismatch' ? `MISMATCH: ${c.why}` : `ERROR: ${c.why}`}
                </td>
              </tr>
            );
          })}
          {files.length === 0 && <tr><td colSpan={6} className="muted">No evidence files on record.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
