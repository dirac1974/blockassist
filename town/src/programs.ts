import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pinned from '../programs/programs.json';
import { sha256 } from './solana';

export interface Programs { rides: Buffer; jury: Buffer }

/** The two programs as the pinned test run built them, or an error in plain words. */
export function readPrograms(): Programs {
  const read = (name: 'rides' | 'jury'): Buffer => {
    let code: Buffer;
    try {
      code = readFileSync(fileURLToPath(new URL(`../programs/${name}.so`, import.meta.url)));
    } catch {
      throw new Error(`The ${name} program is not here yet. Run: npm run programs`);
    }
    if (sha256(code).toString('hex') !== pinned.sha256[name]) {
      throw new Error(`programs/${name}.so is not the file of the pinned test run. Delete it and run: npm run programs`);
    }
    return code;
  };
  return { rides: read('rides'), jury: read('jury') };
}
