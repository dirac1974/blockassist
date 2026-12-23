// Must be the first import of app/_layout.tsx: web3.js, Anchor and Privy read these globals at
// module load. Order matters: getRandomValues before anything that generates keys or nonces.
import 'react-native-get-random-values';
import 'fast-text-encoding';
import 'react-native-url-polyfill/auto';
import '@ethersproject/shims';
import { Buffer } from 'buffer';

const g = globalThis as unknown as { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
