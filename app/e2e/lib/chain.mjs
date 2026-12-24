// After a journey with the town: what My money shows is what the token program says, read here without any code of the app.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../town/package.json', import.meta.url));
const TOKENS = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN_ACCOUNTS = 'ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL';

/** Test dollars have 6 decimals; the amount stands at byte 64 of a token account. */
async function dollarsOf(town, number, mint, owners) {
  const { PublicKey } = require('@solana/web3.js');
  const key = (text) => new PublicKey(text);
  const accountOf = (owner) => PublicKey.findProgramAddressSync([key(owner).toBuffer(), key(TOKENS).toBuffer(), key(mint).toBuffer()], key(TOKEN_ACCOUNTS))[0].toBase58();
  const all = [];
  for (let from = 0; from < owners.length; from += 20) {
    const some = owners.slice(from, from + 20);
    const keys = some.map(accountOf);
    const { accounts } = await town.ask('accounts', { town: number, keys });
    all.push(...accounts.map((a) => (a && a.owner === TOKENS ? Number(Buffer.from(a.data, 'base64').readBigUInt64LE(64)) / 10_000 : 0)));
  }
  return all;
}

export async function compareWithChain(p, town, run) {
  const read = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist-town.world')));
  const chosen = p && await p.page.evaluate(() => localStorage.getItem('blockassist-town.on') === 'yes');
  const before = chosen && await read();
  if (!before?.town || !before.signedIn || !before.me?.onboarded) return; // this journey ends with nobody signed in to the town
  run.step('comparing My money with the chain');
  for (let round = 1; ; round += 1) { // a ride may go on while the page opens
    const asked = p.page.waitForRequest((r) => r.url().endsWith('/town') && (r.postData() ?? '').includes('"news"'));
    await p.page.goto(`${town.url}/me/balance`);
    await asked;
    await p.still();
    const [free, held] = await p.amounts();
    const world = await read();
    const me = world.accounts.find((a) => a.id === world.signedIn).address;
    const mine = world.entries.filter((e) => e.side === 'rider').map((e) => e.id);
    const [onChain, ...rides] = await dollarsOf(town, world.town.number, world.town.mint, [me, ...mine]);
    try {
      return assert.deepEqual({ free, held }, { free: onChain, held: rides.reduce((a, b) => a + b, 0) }, 'My money and the chain differ');
    } catch (error) {
      if (round === 3) throw error;
    }
  }
}
