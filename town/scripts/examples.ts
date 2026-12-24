// Records one answer to every call of protocol.ts, from a real run: npm run examples
import { writeFileSync } from 'node:fs';
import type { Call, Calls } from '../protocol';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { dollarsAddress } from '../../app/src/adapters/town/chain/programs';
import { ids } from '../src/solana';
import { HERE, openPhone, request } from '../test/phone';

const phone = await openPhone({ answers: 'agree' });
const { town, info, me } = phone;
const recorded: Partial<{ [C in Call]: { ask: unknown; answer: Calls[C]['answer'] } }> = {};
type Asked = Exclude<Call, 'hello' | 'join'>;
async function record<C extends Asked>(call: C, ask: Omit<Calls[C]['ask'], 'town'>): Promise<void> {
  const answer = await (town[call] as unknown as (ask: unknown) => Promise<Calls[C]['answer']>)(ask);
  Object.assign(recorded, { [call]: { ask: { town: info.number, ...ask }, answer } });
}

Object.assign(recorded, { hello: { ask: {}, answer: { protocol: 1, rides: String(ids.rides), jury: String(ids.jury) } }, join: { ask: { me }, answer: info } });
await record('addDollars', { cents: 20_00 });
await record('blockhash', {});
await record('findDriver', { pickup: HERE, needs: { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false }, keep: null });
const id = await phone.takeRide();
await record('tell', { id: 'example', ride: id, tell: { what: 'problem', kind: 'very_late', askedCents: 300, words: 'I missed my appointment.' } });
await record('send', await phone.sign([rideCall(me, id, { call: 'open_dispute', cents: 300 })]));
await phone.pass(17);
await record('accounts', { keys: [id, dollarsAddress(info.mint, id), dollarsAddress(info.mint, me), 'So11111111111111111111111111111111111111112'] });
const { n: after, clock: { now: at } } = await town.news({ after: 0, wait: false });
await record('skip', { ride: id, tapped: { after, at } });
await record('history', { ride: id });
await record('online', { on: true, at: HERE.at });
await record('decline', { ride: (await request(phone)).ride });
await record('practice', { speed: 10 });
await record('news', { after: 0, wait: false });
phone.close();

const about = 'One recorded answer to every call of protocol.ts. Made by scripts/examples.ts with throwaway keys; routes are shortened to their ends.';
const short = JSON.stringify({ about, ...recorded }, (name, value) => (name === 'points' ? [value[0], value.at(-1)] : value), 1);
writeFileSync(new URL('../examples/answers.json', import.meta.url), `${short}\n`);
console.log(`${Object.keys(recorded).length} calls recorded`);
