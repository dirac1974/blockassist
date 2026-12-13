// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hasMismatch, verifyAll } from '../src/components/EvidencePanel';
import { manifestHash, MANIFEST_PREFIX, sha256Hex, verifyFile, type EvidenceFile } from '../src/lib/evidence';

const nodeSha = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex');
const enc = (s: string) => new TextEncoder().encode(s);

function file(id: string, side: EvidenceFile['side'], bytes: Uint8Array, kind: EvidenceFile['kind'] = 'dispute'): EvidenceFile {
  const h = nodeSha(bytes);
  return { id, side, kind, storagePath: `order/uploader-${side}/${h}`, recordedSha256: h, sizeBytes: bytes.byteLength, mimeType: 'image/png', createdAt: '2026-12-13T00:00:00Z' };
}

describe('sha256 + manifest', () => {
  it('sha256Hex equals node crypto', async () => {
    const b = enc('photo bytes');
    expect(await sha256Hex(b)).toBe(nodeSha(b));
  });

  it('manifest = sha256(prefix + sorted unique lowercase hashes), as backend _shared/evidence.ts', async () => {
    const h1 = nodeSha('one');
    const h2 = nodeSha('two');
    const expected = nodeSha([MANIFEST_PREFIX, ...[h1, h2].sort()].join('\n'));
    expect(await manifestHash([h2, h1.toUpperCase(), h1])).toBe(expected);
    await expect(manifestHash([])).rejects.toThrow();
    await expect(manifestHash(['zz'])).rejects.toThrow(/not a sha256/);
  });
});

describe('file verification', () => {
  const bytes = enc('receipt.pdf contents');
  const f = file('f1', 'customer', bytes);

  it('match when bytes hash to the recorded sha256 and path', async () => {
    expect(await verifyFile(f, bytes)).toEqual({ status: 'match', actualSha256: f.recordedSha256 });
  });
  it('mismatch when the downloaded bytes differ', async () => {
    const r = await verifyFile(f, enc('tampered'));
    expect(r.status).toBe('mismatch');
  });
  it('mismatch when the storage path names another hash', async () => {
    const r = await verifyFile({ ...f, storagePath: `order/x/${'0'.repeat(64)}` }, bytes);
    expect(r).toMatchObject({ status: 'mismatch', why: expect.stringMatching(/path/) });
  });
});

describe('verifyAll against on-chain hashes', () => {
  const cBytes = [enc('c1'), enc('c2')];
  const aBytes = [enc('a1')];
  const files = [file('c1', 'customer', cBytes[0]), file('c2', 'customer', cBytes[1]), file('a1', 'assistant', aBytes[0])];
  const store = new Map(files.map((f, i) => [f.storagePath, [...cBytes, ...aBytes][i]]));
  const download = async (p: string) => store.get(p)!;

  it('all match', async () => {
    const onChain = {
      customer: await manifestHash([files[0].recordedSha256, files[1].recordedSha256]),
      assistant: await manifestHash([files[2].recordedSha256]),
      deliverable: null,
    };
    const r = await verifyAll(files, onChain, download);
    expect(r.sides.customer.status).toBe('match');
    expect(r.sides.assistant.status).toBe('match');
    expect(r.sides.deliverable.status).toBe('none');
    expect(hasMismatch(r)).toBe(false);
  });

  it('on-chain hash differs from the stored files -> mismatch', async () => {
    const onChain = { customer: await manifestHash([files[0].recordedSha256]), assistant: await manifestHash([files[2].recordedSha256]), deliverable: null };
    const r = await verifyAll(files, onChain, download);
    expect(r.sides.customer).toMatchObject({ status: 'mismatch', why: expect.stringMatching(/differs/) });
    expect(hasMismatch(r)).toBe(true);
  });

  it('a tampered or missing file makes its side a mismatch', async () => {
    const onChain = {
      customer: await manifestHash([files[0].recordedSha256, files[1].recordedSha256]),
      assistant: await manifestHash([files[2].recordedSha256]),
      deliverable: null,
    };
    const r = await verifyAll(files, onChain, async (p) => {
      if (p === files[1].storagePath) return enc('swapped');
      if (p === files[2].storagePath) throw new Error('403');
      return store.get(p)!;
    });
    expect(r.files.get('c2')?.status).toBe('mismatch');
    expect(r.files.get('a1')?.status).toBe('error');
    expect(r.sides.customer.status).toBe('mismatch');
    expect(r.sides.assistant.status).toBe('mismatch');
  });

  it('hash on-chain but no files stored -> mismatch', async () => {
    const r = await verifyAll([], { customer: 'f'.repeat(64), assistant: null, deliverable: null }, download);
    expect(r.sides.customer).toMatchObject({ status: 'mismatch', why: expect.stringMatching(/no files/) });
  });
});
