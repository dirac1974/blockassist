import { afterEach, expect, it } from 'vitest';
import { openChain } from '../src/chain';

const uncaught: unknown[] = [];
const note = (e: unknown): void => { uncaught.push(e); };
afterEach(() => { process.off('uncaughtException', note); });

/** Nothing is read meanwhile, as when the town is busy. */
function busy(ms: number): void {
  const from = Date.now();
  while (Date.now() - from < ms);
}

it('a town can be closed while answers are on their way: every call ends, and nothing is thrown that nobody catches', async () => {
  process.on('uncaughtException', note);
  for (let i = 0; i < 5; i += 1) {
    const chain = openChain();
    await chain.blockhash();
    const calls = Array.from({ length: 40 }, () => chain.blockhash());
    const ends = Promise.allSettled(calls);
    busy(100); // the answers come
    chain.stop();
    busy(100); // the program ends before anybody has read them
    expect(await ends).toHaveLength(40);
    await expect(chain.blockhash()).rejects.toThrow('The town is closed');
    await new Promise((done) => setTimeout(done, 50));
  }
  expect(uncaught).toEqual([]);
});
