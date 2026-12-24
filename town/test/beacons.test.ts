import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBeacons, publishedAt } from '../src/beacons';

const ROUND = 5_000_000;
const NOW = (): number => publishedAt(ROUND) * 1000;
const SIGNATURE = 'ab'.repeat(64);
const answer = (what: object, status = 200): Response => new Response(JSON.stringify(what), { status });
function drand(...answers: (Response | Error)[]): string[] {
  const asked: string[] = [];
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    asked.push(url);
    expect([options.method, options.headers, options.body, options.redirect]).toEqual([undefined, undefined, undefined, 'error']);
    const next = answers.shift() ?? new Error('no internet');
    if (next instanceof Error) throw next;
    return next;
  });
  return asked;
}
afterEach(() => vi.unstubAllGlobals());

describe('the public random numbers', () => {
  it('asks for the number and tells nothing else, and only once', async () => {
    const asked = drand(answer({ round: ROUND, signature: SIGNATURE }));
    const beacons = createBeacons(NOW);
    const both = await Promise.all([beacons.get(ROUND), beacons.get(ROUND)]);
    expect(both).toEqual(Array(2).fill({ signature: Buffer.from(SIGNATURE, 'hex') }));
    await beacons.get(ROUND);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(new RegExp(`^https://api\\.drand\\.sh/[0-9a-f]{64}/public/${ROUND}$`));
  });

  it('asks a second server if the first does not answer, and again later if none did', async () => {
    const asked = drand(new Error('down'), answer({ round: ROUND, signature: SIGNATURE }));
    expect(await createBeacons(NOW).get(ROUND)).toHaveProperty('signature');
    expect(asked.map((a) => new URL(a).host)).toEqual(['api.drand.sh', 'api2.drand.sh']);
    const again = drand();
    const beacons = createBeacons(NOW);
    expect(await beacons.get(ROUND)).toEqual({ missing: 'offline' });
    expect(await beacons.get(ROUND)).toEqual({ missing: 'offline' });
    expect(again).toHaveLength(4);
  });

  it('does not wait long for a server that hangs, and gives up when both do', async () => {
    let hangs = 1;
    const ended: string[] = [];
    vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => (hangs-- > 0
      ? new Promise((_, failed) => { signal.addEventListener('abort', () => { ended.push(new URL(url).host); failed(signal.reason); }); })
      : Promise.resolve(answer({ round: ROUND, signature: SIGNATURE }))));
    let began = Date.now();
    expect(await createBeacons(NOW).get(ROUND)).toHaveProperty('signature');
    expect(Date.now() - began).toBeLessThan(1500);
    expect(ended).toEqual(['api.drand.sh']);
    hangs = 2;
    began = Date.now();
    expect(await createBeacons(NOW).get(ROUND)).toEqual({ missing: 'offline' });
    expect(Date.now() - began).toBeLessThan(4500);
  }, 10_000);

  it('takes nothing that is not an answer to the question', async () => {
    const wrong = [{ round: ROUND + 1, signature: SIGNATURE }, { round: ROUND, signature: SIGNATURE.slice(2) }, { round: ROUND, signature: 5 }, {}, { round: ROUND, signature: SIGNATURE, more: 'x'.repeat(5000) }];
    for (const what of wrong) {
      drand(answer(what), answer(what));
      expect(await createBeacons(NOW).get(ROUND)).toEqual({ missing: 'offline' });
    }
    drand(answer({ round: ROUND, signature: SIGNATURE }, 500));
    expect(await createBeacons(NOW).get(ROUND)).toEqual({ missing: 'offline' });
  });

  it('stops reading an answer that does not end', async () => {
    let [letters, ended] = [0, 0];
    const endless = (): Response => new Response(new ReadableStream({
      pull(to) { letters += 1000; to.enqueue(new TextEncoder().encode(' '.repeat(1000))); },
      cancel() { ended += 1; },
    }));
    drand(endless(), endless());
    expect(await createBeacons(NOW).get(ROUND)).toEqual({ missing: 'offline' });
    expect(letters).toBeLessThan(10_000); // of both together
    expect(ended).toBe(2);
  });

  it('does not ask for a number that does not exist yet', async () => {
    const asked = drand();
    expect(await createBeacons(() => NOW() - 1).get(ROUND)).toEqual({ missing: 'not_published' });
    expect(asked).toEqual([]);
  });
});
