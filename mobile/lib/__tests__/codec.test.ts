import { createHash } from 'node:crypto';
import { Keypair } from '@solana/web3.js';
import { describe, expect, it } from 'vitest';
import { base58Encode, base64ToBytes, bytesToBase64, bytesToHex, hexToBytes } from '../base58';
import { canonicalJson, manifestHash, sha256Hex } from '../hash';
import { formatUsdcBase, parseUsdInput } from '../money';

describe('codecs', () => {
  it('base58 matches web3.js public keys, including leading zeros', () => {
    for (let i = 0; i < 20; i++) {
      const k = Keypair.generate().publicKey;
      expect(base58Encode(k.toBytes())).toBe(k.toBase58());
    }
    expect(base58Encode(new Uint8Array(32))).toBe('11111111111111111111111111111111');
  });
  it('base64 and hex round-trip', () => {
    const b = Uint8Array.from({ length: 67 }, (_, i) => (i * 37) % 256);
    expect(bytesToBase64(b)).toBe(Buffer.from(b).toString('base64'));
    expect(base64ToBytes(Buffer.from(b).toString('base64'))).toEqual(b);
    expect(hexToBytes(bytesToHex(b))).toEqual(b);
    expect(() => hexToBytes('zz')).toThrow();
  });
});

describe('hashes', () => {
  it('canonical JSON sorts keys at every level and stringifies bigints', () => {
    expect(canonicalJson({ b: 1, a: { d: [2n, 'x'], c: null } })).toBe('{"a":{"c":null,"d":["2","x"]},"b":1}');
  });
  it('manifest hash = sha256 of prefix + sorted unique lowercase file hashes (backend evidence.ts)', () => {
    const f1 = sha256Hex('photo-1');
    const f2 = sha256Hex('photo-2');
    const expected = createHash('sha256').update(['blockassist-evidence-v1', ...[f1, f2].sort()].join('\n')).digest('hex');
    expect(bytesToHex(manifestHash([f2, f1.toUpperCase(), f1]))).toBe(expected);
    expect(() => manifestHash([])).toThrow();
    expect(() => manifestHash(['abc'])).toThrow();
  });
});

describe('money (bigint base units only)', () => {
  it('parses typed USD amounts without floats', () => {
    expect(parseUsdInput('12.34')).toBe(12_340_000n);
    expect(parseUsdInput('0.000001')).toBe(1n);
    expect(parseUsdInput('0.1')).toBe(100_000n);
    expect(parseUsdInput('0')).toBeNull();
    expect(parseUsdInput('1.2345678')).toBeNull();
    expect(parseUsdInput('-1')).toBeNull();
    expect(parseUsdInput('100001')).toBeNull();
    expect(parseUsdInput('abc')).toBeNull();
  });
  it('formats base units', () => {
    expect(formatUsdcBase(12_340_000n)).toBe('$12.34 USDC');
    expect(formatUsdcBase(1n)).toBe('$0.000001 USDC');
  });
});
