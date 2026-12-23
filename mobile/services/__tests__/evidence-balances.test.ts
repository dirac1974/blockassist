import { DEVNET_USDC_MINT, clusterConfig, collateralPda, usdcAta } from '@blockassist/sdk';
import { PublicKey, type Connection } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { bytesToHex } from '../../lib/base58';
import { manifestHash, sha256Hex } from '../../lib/hash';
import { newKey } from '../../test-support/chain-fixtures';
import { fakeDb } from '../../test-support/fake-db';
import { fetchCollateralSummary, fetchUsdcBalance } from '../balances';
import { evidencePath, uploadEvidence } from '../evidence';
import { IDLE, runTx, type TxState } from '../../hooks/useTxAction';

const ORDER = '11111111-2222-4333-8444-555555555555';
const ME = '99999999-2222-4333-8444-555555555555';

describe('uploadEvidence', () => {
  const photo = { bytes: new Uint8Array([1, 2, 3, 4]), mimeType: 'image/jpeg' };

  it('uploads to evidence/<order>/<uploader>/<sha256>, records the row and returns the manifest hash', async () => {
    const f = fakeDb();
    const r = await uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'deliverable', files: [photo] });
    const sha = sha256Hex(photo.bytes);
    expect(f.uploads).toEqual([{ bucket: 'evidence', path: `${ORDER}/${ME}/${sha}`, body: expect.any(ArrayBuffer), opts: { contentType: 'image/jpeg', upsert: false } }]);
    expect(f.calls[0]).toEqual({
      table: 'evidence_objects',
      ops: [['insert', [{ order_uuid: ORDER, kind: 'deliverable', storage_path: evidencePath(ORDER, ME, sha), sha256: sha, size_bytes: 4, mime_type: 'image/jpeg' }]]],
    });
    expect(bytesToHex(r.manifestHash)).toBe(bytesToHex(manifestHash([sha])));
  });

  it('treats an already-uploaded file as done (retry after a failed transaction gives the same hash)', async () => {
    const f = fakeDb(() => ({ data: null, error: { message: 'duplicate key', code: '23505' } }));
    f.failUploads({ message: 'The resource already exists', statusCode: '409' });
    const r = await uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'dispute', files: [photo] });
    expect(r.fileSha256s).toEqual([sha256Hex(photo.bytes)]);
  });

  it('rejects unsupported types, empty and oversized files, and real upload errors', async () => {
    const f = fakeDb();
    await expect(uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'dispute', files: [] })).rejects.toThrow();
    await expect(uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'dispute', files: [{ bytes: photo.bytes, mimeType: 'image/gif' }] })).rejects.toThrow(/unsupported/);
    await expect(uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'dispute', files: [{ bytes: new Uint8Array(0), mimeType: 'image/png' }] })).rejects.toThrow();
    f.failUploads({ message: 'new row violates row-level security policy', statusCode: '403' });
    await expect(uploadEvidence(f.db, { orderUuid: ORDER, uploaderId: ME, kind: 'dispute', files: [photo] })).rejects.toThrow(/upload failed/);
  });
});

describe('balances', () => {
  const owner = newKey();
  it('USDC balance is read from the owner ATA as an exact bigint; no ATA = 0', async () => {
    const ata = usdcAta(DEVNET_USDC_MINT, owner);
    const conn = {
      getAccountInfo: vi.fn(async (k: PublicKey) => (k.equals(ata) ? { data: Buffer.alloc(0) } : null)),
      getTokenAccountBalance: vi.fn(async () => ({ context: { slot: 1 }, value: { amount: '123456789012345678', decimals: 6, uiAmount: 1.2e11 } })),
    };
    expect(await fetchUsdcBalance(conn as unknown as Connection, DEVNET_USDC_MINT, owner.toBase58())).toBe(123_456_789_012_345_678n);
    expect(await fetchUsdcBalance(conn as unknown as Connection, DEVNET_USDC_MINT, newKey().toBase58())).toBe(0n);
  });
  it('collateral summary is null when the account does not exist', async () => {
    const ids = clusterConfig('devnet').programIds;
    const getAccountInfo = vi.fn(async () => null);
    expect(await fetchCollateralSummary({ getAccountInfo } as unknown as Connection, ids, owner.toBase58())).toBeNull();
    expect((getAccountInfo.mock.calls[0] as unknown as [PublicKey])[0].equals(collateralPda(ids, owner))).toBe(true);
  });
});

describe('runTx (useTxAction core)', () => {
  it('tracks busy / error / last signature and runs one action at a time', async () => {
    let state: TxState = IDLE;
    const set = (s: TxState) => {
      state = s;
    };
    const p = runTx('Paying', state, set, async () => 'SIG1');
    expect(state.busy).toBe('Paying');
    expect(await runTx('Other', state, set, async () => 'X')).toBeUndefined();
    expect(await p).toBe('SIG1');
    expect(state).toEqual({ busy: null, error: null, lastSignature: 'SIG1' });
    expect(await runTx('Fail', state, set, async () => Promise.reject(new Error('insufficient funds')))).toBeUndefined();
    expect(state).toEqual({ busy: null, error: 'insufficient funds', lastSignature: 'SIG1' });
  });
});
