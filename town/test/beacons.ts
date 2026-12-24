import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createBeacons, type Beacons } from '../src/beacons';

// Real beacons, kept with the tests, which never ask the internet. A test that needs others: TOWN_RECORD=1 npm test

const FILE = fileURLToPath(new URL('./beacons.json', import.meta.url));
const known = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>;
const drand = process.env.TOWN_RECORD ? createBeacons() : null;

export const recorded: Beacons = {
  async get(round) {
    const kept = known[round];
    if (kept) return { signature: Buffer.from(kept, 'base64') };
    const beacon = await drand?.get(round) ?? { missing: 'offline' as const };
    if ('signature' in beacon) {
      known[round] = beacon.signature.toString('base64');
      const now = { ...JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>, ...known };
      writeFileSync(FILE, `${JSON.stringify(now, null, 1)}\n`);
    }
    return beacon;
  },
  forget: () => {},
};

export { noBeacons as offline } from '../src/beacons';
