// Records one answer to every call of protocol.ts, and a ride with neighbors step by step, from real runs: npm run examples
import { writeFileSync } from 'node:fs';
import type { Call, Calls } from '../protocol';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { dollarsAddress } from '../../app/src/adapters/town/chain/programs';
import { ids, sdk } from '../src/solana';
import { HERE, openPhone, request } from '../test/phone';

const phone = await openPhone({ answers: 'agree' }, 7, false, { problems: 12 }); // a fixed clock and recorded beacons
const { town, info, me } = phone;
const recorded: Partial<{ [C in Call]: { ask: unknown; answer: Calls[C]['answer'] } }> = {};
type Asked = Exclude<Call, 'hello' | 'join' | 'leave'>;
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
await record('findCase', {});
await record('online', { on: true, at: HERE.at });
await record('decline', { ride: (await request(phone)).ride });
await record('practice', { speed: 10 });
await record('news', { after: 0, wait: false });
phone.close();

const about = 'One recorded answer to every call of protocol.ts. Made by scripts/examples.ts with throwaway keys; routes are shortened to their ends.';
const short = JSON.stringify({ about, ...recorded }, (name, value) => (name === 'points' ? [value[0], value.at(-1)] : value), 1);
writeFileSync(new URL('../examples/answers.json', import.meta.url), `${short}\n`);
console.log(`${Object.keys(recorded).length} calls recorded`);

/** One ride of the person, asked for by neighbors twice: in the first round only two votes are opened. */
const second = await openPhone({ answers: 'counter', saysYes: (place) => place !== 2, votes: (seat) => ([0, 5000, 2500, 7500, 'cannot_tell'] as const)[seat]!, opens: (seat, round) => round === 1 || seat < 2 }, 7, false);
const ride = await second.takeRide();
await second.until(4);
await second.tell(ride, { what: 'problem', kind: 'very_late', askedCents: 500, words: 'I missed my appointment.' });
await second.act(ride, { call: 'open_dispute', cents: 500 });
await second.pass(17);
await second.act(ride, { call: 'ask_panel' });
const keys = [ride, (await second.address(ride, 0)).key, (await second.address(ride, 1)).key, String(sdk.poolPda(ids, 0n)), String(sdk.poolPda(ids, 1n))];
const steps: Record<string, Calls['accounts']['answer']> = {};
const look = async (name: string): Promise<void> => { steps[name] = await second.town.accounts({ keys }); };
const names = ['drawn', 'seated', 'sealed', 'failed', 'drawn_again', 'seated_again', 'sealed_again', 'opened'];
for (const name of names) {
  await second.town.skip({ ride });
  await look(name);
}
const [first, redraw] = [(await second.panel(ride, 0))!, (await second.panel(ride, 1))!];
if (first.votes.filter((v) => v !== null).length !== 2 || redraw.votes.filter((v) => v !== null).length !== 5 || (await second.ride(ride)).state !== 'settled') throw new Error('not the story it should be');
const panels = {
  about: 'A ride of the person that went to neighbors twice, on the real programs with real drand beacons. `accounts` in the order of `keys`: ride, panel of round 0, panel of round 1, the pool used, the next pool (none). In round 0 only two votes were opened. Made by scripts/examples.ts with throwaway keys.',
  me: second.me, payer: second.info.payer, keys, drawn: await second.said('drawn'), steps,
};
writeFileSync(new URL('../examples/panels.json', import.meta.url), `${JSON.stringify(panels, null, 1)}\n`);
second.close();
