import { sdk } from './solana';
import type { NoDraw } from '../protocol';

// The public random numbers of drand (evmnet). This is the only thing the town ever asks the internet: a number in, 64
// bytes out, nothing about anybody. The jury program checks drand's signature, so a wrong answer cannot decide a draw.

const NETWORK = '04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3';
const HOSTS = ['https://api.drand.sh', 'https://api2.drand.sh'];
const PATIENCE = 4000;
const MOST_LETTERS = 2000;

export type Beacon = { signature: Buffer } | { missing: Extract<NoDraw, 'offline' | 'not_published'> };
export interface Beacons { get(round: number): Promise<Beacon>; forget(round: number): void }

export const publishedAt = (round: number): number => Number(sdk.DRAND_GENESIS) + (round - 1) * Number(sdk.DRAND_PERIOD); // seconds

/** As without internet: no neighbors are drawn, and the 7-day rule decides. */
export const noBeacons: Beacons = { get: async () => ({ missing: 'offline' }), forget: () => {} };

async function ask(host: string, round: number): Promise<Buffer | null> {
  try {
    const answer = await fetch(`${host}/${NETWORK}/public/${round}`, { signal: AbortSignal.timeout(PATIENCE), redirect: 'error' });
    if (!answer.ok || Number(answer.headers.get('content-length')) > MOST_LETTERS) return null;
    const said = JSON.parse((await answer.text()).slice(0, MOST_LETTERS)) as { round?: unknown; signature?: unknown };
    return said.round === round && typeof said.signature === 'string' && /^[0-9a-f]{128}$/.test(said.signature) ? Buffer.from(said.signature, 'hex') : null;
  } catch {
    return null;
  }
}

/** Every number is asked for once. What did not come is asked for again the next time. */
export function createBeacons(realNow: () => number = Date.now): Beacons {
  const known = new Map<number, Promise<Buffer | null>>();
  return {
    async get(round) {
      if (publishedAt(round) * 1000 > realNow()) return { missing: 'not_published' };
      const asked = known.get(round) ?? HOSTS.reduce<Promise<Buffer | null>>(async (before, host) => (await before) ?? ask(host, round), Promise.resolve(null));
      known.set(round, asked);
      const signature = await asked;
      if (signature) return { signature };
      known.delete(round);
      return { missing: 'offline' };
    },
    forget: (round) => { known.delete(round); },
  };
}
