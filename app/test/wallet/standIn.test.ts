import { randomBytes as secure } from 'node:crypto';
import { verify } from '@noble/ed25519';
import { base58, hex } from '@scure/base';
import { describe, expect, it } from 'vitest';
import { createStandInWallets, damagedKeyOf, testKeyOf } from '../../src/adapters/wallet/standIn';

function phone(options: { practice?: boolean; bytes?: (n: number) => Uint8Array; full?: boolean } = {}) {
  const data = new Map<string, string>();
  const service = createStandInWallets({
    read: async (key) => data.get(key) ?? null,
    write: async (key, value) => { if (options.full) throw new Error('quota'); data.set(key, value); },
    randomBytes: options.bytes ?? ((n) => Uint8Array.from(secure(n))),
    practice: () => options.practice ?? true,
  });
  return { data, service };
}

describe('the stand-in for a wallet service', () => {
  it('makes real ed25519 keys: the first example of RFC 8032', async () => {
    const { service } = phone({ bytes: () => hex.decode('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60') });
    const wallet = await service.open('a');
    expect(hex.encode(base58.decode(wallet.address()))).toBe('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
    expect(hex.encode(await wallet.sign(new Uint8Array()))).toBe(
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
    );
  });

  it('gives one person the same wallet each time, and another person another one', async () => {
    const { service } = phone();
    const [a, again, b] = [await service.open('a'), await service.open('a'), await service.open('b')];
    expect(again.address()).toBe(a.address());
    expect(b.address()).not.toBe(a.address());
    const message = new TextEncoder().encode('hello');
    expect(verify(await again.sign(message), message, base58.decode(a.address()))).toBe(true);
    expect(verify(await b.sign(message), message, base58.decode(a.address()))).toBe(false);
  });

  it('serves nobody outside practice, and makes no key', async () => {
    const { service, data } = phone({ practice: false });
    expect(service.testOnly).toBe(true);
    await expect(service.open('a')).rejects.toThrow('practice only');
    expect(data.size).toBe(0);
  });

  it('works on a phone that cannot save, until the app is closed', async () => {
    const { service, data } = phone({ full: true });
    expect((await service.open('a')).address()).toBe((await service.open('a')).address());
    expect(data.size).toBe(0);
  });

  it('replaces a damaged key only once the damaged one is kept', async () => {
    const data = new Map([[testKeyOf('a'), 'damaged']]);
    let full = true;
    const service = createStandInWallets({
      read: async (key) => data.get(key) ?? null, write: async (key, value) => { if (full && key === damagedKeyOf('a')) throw new Error('quota'); data.set(key, value); },
      randomBytes: (n) => Uint8Array.from(secure(n)), practice: () => true,
    });
    const first = await service.open('a');
    expect(data.get(testKeyOf('a'))).toBe('damaged');
    expect((await service.open('a')).address()).toBe(first.address()); // until the app is closed
    full = false;
    const later = createStandInWallets({ read: async (key) => data.get(key) ?? null, write: async (key, value) => { data.set(key, value); }, randomBytes: (n) => Uint8Array.from(secure(n)), practice: () => true });
    const next = await later.open('a');
    expect(data.get(damagedKeyOf('a'))).toBe('damaged');
    expect((await later.open('a')).address()).toBe(next.address());
  });

  it('never replaces a key it could not read', async () => {
    const written: string[] = [];
    const service = createStandInWallets({ read: () => Promise.reject(new Error('busy')), write: async (key) => { written.push(key); }, randomBytes: (n) => new Uint8Array(n), practice: () => true });
    await expect(service.open('a')).rejects.toThrow('busy');
    expect(written).toEqual([]);
  });

  it('refuses a random source that gives too little', async () => {
    const { service, data } = phone({ bytes: () => new Uint8Array(4) });
    await expect(service.open('a')).rejects.toThrow('too little');
    expect(data.has(testKeyOf('a'))).toBe(false);
  });
});
