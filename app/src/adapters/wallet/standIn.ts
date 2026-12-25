import { getPublicKey, hashes, sign } from '@noble/ed25519';
import { sha512 } from '@noble/hashes/sha2.js';
import { base58, hex } from '@scure/base';
import type { Wallet, WalletService } from './types';

// FOR PRACTICE AND A LOCAL TEST CHAIN ONLY. NEVER FOR REAL MONEY.
// The secret keys lie readable in this phone's ordinary storage: any script on the page, and anybody who can open the
// browser's tools, can take them. Nothing is kept anywhere else, so a wallet cannot come back on another phone, or on
// this one once its data is erased.

hashes.sha512 = sha512; // phones have no WebCrypto, which the library would use otherwise

const TEST_KEYS = 'blockassist.testkey.';
export const testKeyOf = (accountId: string): string => TEST_KEYS + accountId;
export const isTestKey = (key: string): boolean => key.startsWith(TEST_KEYS);
export const damagedKeyOf = (accountId: string): string => `${testKeyOf(accountId)}.damaged`;

const SECRET_BYTES = 32;
const isSecret = (text: string): boolean => /^[0-9a-f]{64}$/.test(text);

export interface StandInOptions {
  read: (key: string) => Promise<string | null>; // rejects if it cannot tell: a new key must never replace one that is there
  write: (key: string, value: string) => Promise<void>;
  randomBytes: (length: number) => Uint8Array; // the platform's secure source
  practice: () => boolean;
}

export function createStandInWallets({ read, write, randomBytes, practice }: StandInOptions): WalletService {
  const unsaved = new Map<string, string>(); // a phone that cannot save still works until the app is closed

  async function secretOf(accountId: string): Promise<Uint8Array> {
    const key = testKeyOf(accountId);
    const known = unsaved.get(key) ?? await read(key);
    if (known !== null && isSecret(known)) return hex.decode(known);
    const secret = randomBytes(SECRET_BYTES);
    if (secret.length !== SECRET_BYTES) throw new Error('The random source gave too little');
    try {
      if (known !== null) await write(damagedKeyOf(accountId), known); // only then may the new one take its place
      await write(key, hex.encode(secret));
    } catch {
      unsaved.set(key, hex.encode(secret));
    }
    return secret;
  }

  return {
    testOnly: true,
    /** A key that is damaged or gone is replaced by a new one. The address tells: it is another one then. */
    async open(accountId): Promise<Wallet> {
      if (!practice()) throw new Error('The stand-in wallet is for practice only');
      const secret = await secretOf(accountId);
      const address = base58.encode(getPublicKey(secret));
      return { address: () => address, sign: async (message) => sign(message, secret) };
    },
  };
}
