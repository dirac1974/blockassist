import { Buffer } from 'buffer';

// web3.js and Anchor expect Node's Buffer global.
const g = globalThis as unknown as { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
