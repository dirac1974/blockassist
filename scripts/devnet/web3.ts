// One copy of @solana/web3.js shared with the SDK: load the SDK's own install (sdk/node_modules),
// so PublicKey/Keypair/Transaction here are the same classes the SDK builders use. Types come from
// the same copy through tsconfig "paths". Requires `npm ci` in sdk/ first.
import { createRequire } from 'node:module';

export type Web3 = typeof import('@solana/web3.js');

export const web3: Web3 = createRequire(new URL('../../sdk/package.json', import.meta.url))('@solana/web3.js') as Web3;
