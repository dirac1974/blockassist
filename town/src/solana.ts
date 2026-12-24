// The only file that knows where the Solana tools come from. The town builds its messages with the project's SDK; the app
// has its own encoding, so each of them checks the other.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';

export { ComputeBudgetProgram, Keypair, Message, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
export * as sdk from '../../sdk/src/index';
import * as sdk from '../../sdk/src/index';

export const ids = sdk.IDL_PROGRAM_IDS;
export const LOADER = new PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
export const TOKEN = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
export const MINT_BYTES = 82;
export const UNITS_PER_CENT = 10_000n;

export const sha256 = (...parts: Uint8Array[]): Buffer => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest();
export const base58 = (bytes: Uint8Array): string => new PublicKey(bytes).toBase58(); // 32 bytes
export const genesisOf = (number: number): string => base58(sha256(Buffer.from(`blockassist town v1/${number}`)));

/** Signs bytes exactly as they are. Several times faster than the way web3.js does it. */
export function signBytes(key: Keypair, bytes: Uint8Array): Buffer {
  const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
  const jwk = { kty: 'OKP', crv: 'Ed25519', d: b64(key.secretKey.subarray(0, 32)), x: b64(key.publicKey.toBytes()) };
  return sign(null, bytes, createPrivateKey({ key: jwk, format: 'jwk' }));
}

/** One transaction of the town itself. The first signer pays. */
export function signed(blockhash: string, instructions: TransactionInstruction[], signers: Keypair[]): { bytes: Buffer; writes: string[] } {
  const tx = new Transaction().add(...instructions);
  tx.feePayer = signers[0]!.publicKey;
  tx.recentBlockhash = blockhash;
  const message = tx.serializeMessage();
  for (const key of signers) tx.addSignature(key.publicKey, signBytes(key, message));
  const writes = instructions.flatMap((i) => i.keys.filter((k) => k.isWritable).map((k) => k.pubkey.toBase58()));
  return { bytes: tx.serialize({ verifySignatures: false }), writes }; // the chain checks them
}

export function createMint(payer: PublicKey, mint: PublicKey, authority: PublicKey, lamports: number): TransactionInstruction[] {
  const data = Buffer.concat([Buffer.of(20, 6), authority.toBuffer(), Buffer.of(0)]); // InitializeMint2, 6 decimals, nobody can freeze
  return [
    SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: mint, space: MINT_BYTES, lamports, programId: TOKEN }),
    new TransactionInstruction({ programId: TOKEN, keys: [{ pubkey: mint, isSigner: false, isWritable: true }], data }),
  ];
}

export function mintTo(payer: PublicKey, mint: PublicKey, authority: PublicKey, owner: PublicKey, cents: number): TransactionInstruction[] {
  const data = Buffer.alloc(9);
  data[0] = 7; // MintTo
  data.writeBigUInt64LE(BigInt(cents) * UNITS_PER_CENT, 1);
  const keys = [
    { pubkey: mint, isSigner: false, isWritable: true },
    { pubkey: sdk.usdcAta(mint, owner), isSigner: false, isWritable: true },
    { pubkey: authority, isSigner: true, isWritable: false },
  ];
  return [sdk.createUsdcAtaIx(payer, owner, mint), new TransactionInstruction({ programId: TOKEN, keys, data })];
}

/** Cents in a token account; 0 if there is none. */
export const centsIn = (data: Buffer | null): number => (data ? Number(data.readBigUInt64LE(64) / UNITS_PER_CENT) : 0);
