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

// A panel's account: after the mark, the ride and the time of the report its round, and after who paid, three numbers and the ten who were asked, who said yes.
const ROUND_AT = 8 + 32 + 8;
const YES_AT = ROUND_AT + 1 + 32 + 3 * 8 + 10 * 32;

/** Why the person's own group was the last one, as the town or the chain says it, or null if there is no good reason. */
export function whyNoSecondGroup({ noDraw, panels }) {
  if (panels.length === 1) return noDraw === 'too_late' ? 'too late' : null;
  const second = Buffer.from(panels[1], 'base64');
  assert.equal(second[ROUND_AT], 1, 'this is not the second group');
  return second.subarray(YES_AT, YES_AT + 10).filter((yes) => yes === 1).length < 3 ? 'too few were free' : null;
}

export async function compareWithChain(p, town, run) {
  const read = () => p.page.evaluate(() => JSON.parse(localStorage.getItem('blockassist-town.world')));
  const chosen = p && await p.page.evaluate(() => localStorage.getItem('blockassist-town.on') === 'yes');
  const before = chosen && await read();
  if (!before?.town || !before.signedIn || !before.me?.onboarded) return; // this journey ends with nobody signed in to the town
  run.step('comparing My money with the chain');
  for (let round = 1; ; round += 1) { // a ride may go on while the page opens
    await p.knowing(() => p.open('/me/balance'));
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
