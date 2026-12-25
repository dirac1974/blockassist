import { sdk } from './solana';
import type { NoDraw } from '../protocol';

// The public random numbers of drand (evmnet). This is the only thing the town ever asks the internet: a number in, 64
// bytes out, nothing about anybody. The jury program checks drand's signature, so a wrong answer cannot decide a draw.

const NETWORK = '04f1e9062b8a81f848fded9c12306733282b2727ecced50032187751166ec8c3';
const HOSTS = ['https://api.drand.sh', 'https://api2.drand.sh'];
const PATIENCE = 4000; // for both hosts together
const SECOND_HOST = 1000; // asked after this long, or as soon as the first has said no
const MOST_LETTERS = 2000;

export type Beacon = { signature: Buffer } | { missing: Extract<NoDraw, 'offline' | 'not_published'> };
export interface Beacons { get(round: number): Promise<Beacon>; forget(round: number): void }

export const publishedAt = (round: number): number => Number(sdk.DRAND_GENESIS) + (round - 1) * Number(sdk.DRAND_PERIOD); // seconds

/** As without internet: no neighbors are drawn, and the 7-day rule decides. */
export const noBeacons: Beacons = { get: async () => ({ missing: 'offline' }), forget: () => {} };

/** Stops at once when it gets too long: how much there is going to be is only what the server says. */
async function shortText(answer: Response): Promise<string | null> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of answer.body ?? []) {
    length += part.length;
    if (length > MOST_LETTERS) return null; // leaving the loop ends the connection
    parts.push(part);
  }
  return Buffer.concat(parts).toString();
}

async function ask(host: string, round: number, late: AbortSignal): Promise<Buffer | null> {
  try {
    const answer = await fetch(`${host}/${NETWORK}/public/${round}`, { signal: late, redirect: 'error' });
    const text = answer.ok ? await shortText(answer) : null;
    if (text === null) return null;
    const said = JSON.parse(text) as { round?: unknown; signature?: unknown };
    return said.round === round && typeof said.signature === 'string' && /^[0-9a-f]{128}$/.test(said.signature) ? Buffer.from(said.signature, 'hex') : null;
  } catch {
    return null;
  }
}

/** From whichever host has it first. */
async function fetched(round: number): Promise<Buffer | null> {
  const over = new AbortController();
  const late = AbortSignal.any([over.signal, AbortSignal.timeout(PATIENCE)]);
  const [first, second] = HOSTS.map((host) => (signal: AbortSignal) => ask(host, round, signal));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const one = first!(late);
    const early = await Promise.race([one, new Promise<null>((done) => { timer = setTimeout(done, SECOND_HOST, null); })]);
    if (early) return early;
    const two = second!(late);
    return await Promise.any([one, two].map(async (x) => (await x) ?? Promise.reject(new Error('nothing')))).catch(() => null);
  } finally {
    clearTimeout(timer);
    over.abort(); // the slower one is not needed any more
  }
}

/** Every number is asked for once. What did not come is asked for again the next time. */
export function createBeacons(realNow: () => number = Date.now): Beacons {
  const known = new Map<number, Promise<Buffer | null>>();
  return {
    async get(round) {
      if (publishedAt(round) * 1000 > realNow()) return { missing: 'not_published' };
      const asked = known.get(round) ?? fetched(round);
      known.set(round, asked);
      const signature = await asked;
      if (signature) return { signature };
      known.delete(round);
      return { missing: 'offline' };
    },
    forget: (round) => { known.delete(round); },
  };
}

const GRACE = 300; // usually a number is there after a tenth of a second
const NOT_AGAIN = 10_000;

export type Numbers = ReturnType<typeof createNumbers>;

/**
 * Numbers for a town that does one thing at a time. Nothing there waits long for the internet: a number that takes longer
 * is fetched on the side, and `arrived` is called when it is known or did not come.
 */
export function createNumbers(beacons: Beacons, arrived: () => void) {
  const known = new Map<number, Buffer>();
  const failed = new Map<number, { why: Extract<NoDraw, 'offline' | 'not_published'>; at: number }>();
  const asking = new Map<number, Promise<void>>();
  const awaited = new Set<number>();
  let slow = false;

  function ask(round: number): void {
    if (known.has(round) || asking.has(round)) return;
    failed.delete(round);
    asking.set(round, beacons.get(round).then((beacon) => {
      asking.delete(round);
      if ('signature' in beacon) {
        known.set(round, beacon.signature);
        slow = false;
      } else failed.set(round, { why: beacon.missing, at: Date.now() });
      if (awaited.delete(round)) arrived();
    }));
  }

  /** Until it is known or did not come, but not longer than this. */
  async function settled(round: number, most: number): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([asking.get(round), new Promise<void>((done) => { timer = setTimeout(done, most); })]);
    clearTimeout(timer);
  }

  return {
    ask, settled,
    isAsking: (round: number): boolean => asking.has(round),
    /** The number, or why there is none, or null while it is on its way. */
    async soon(round: number): Promise<Beacon | null> {
      const before = failed.get(round);
      if (!before || Date.now() - before.at > NOT_AGAIN) ask(round);
      if (asking.has(round)) await settled(round, slow ? 0 : GRACE);
      if (asking.has(round)) {
        slow = true;
        awaited.add(round);
        return null;
      }
      const signature = known.get(round);
      return signature ? { signature } : { missing: failed.get(round)!.why };
    },
    /** What came is not from drand. */
    wrong(round: number): void {
      known.delete(round);
      beacons.forget(round);
      failed.set(round, { why: 'offline', at: Date.now() });
    },
  };
}
