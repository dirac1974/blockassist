import { afterEach, describe, expect, it } from 'vitest';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { termsHash } from '../../app/src/adapters/town/terms';
import { dice, openPhone, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

const EVERYTHING = ['cancel_ride', 'mark_arrived', 'start_trip', 'end_trip', 'confirm', 'concede', 'ask_panel'] as const;
const FITTING: Partial<Record<string, readonly (typeof EVERYTHING)[number][]>> = {
  on_the_way: ['mark_arrived'], arrived: ['start_trip'], in_trip: ['end_trip'], agreeing: ['ask_panel', 'concede'],
};

/**
 * Somebody who presses anything at any time, as rider and as driver, for weeks of town time. The town compares its own
 * record with the chain after every step and stops with 'broken' at the first difference, so getting to the end is the test.
 */
async function anything(seed: number, steps: number): Promise<Record<string, number>> {
  phone = await openPhone({}, seed);
  const roll = dice(seed * 1000 + 1);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
  const { town, me } = phone;
  const rides: string[] = [];
  const count: Record<string, number> = {};
  const note = (what: string): void => { count[what] = (count[what] ?? 0) + 1; };
  const quietly = async (what: string, work: Promise<unknown>): Promise<void> => {
    try {
      const answer = await work as { sent?: string } | null;
      note(`${what} ${answer?.sent ?? 'done'}`);
    } catch (error) {
      if ((error as Error).message !== 'not_now') throw error;
      note(`${what} not_now`);
    }
  };
  for (let i = 0; i < steps; i++) {
    const id = rides.length > 0 ? pick(rides.slice(-3)) : null;
    const cents = Math.floor(roll() * 900);
    const what = pick(['book', 'pass', 'pass', 'skip', 'digits', 'act', 'act', 'act', 'act', 'offer', 'offer', 'tell', 'online', 'trip', 'dollars', 'request', 'request', 'speed'] as const);
    if (what === 'book' && (await phone.cents(me)) > 40_00) rides.push(await phone.book());
    else if (what === 'pass') await phone.pass(Math.ceil(roll() * 25));
    else if (what === 'online') await town.online({ on: roll() < 0.7, at: [-115.15, 36.12] });
    else if (what === 'trip') await town.practice({ nextTrip: pick(['smooth', 'short', 'late', 'no_driver']) });
    else if (what === 'speed') await town.practice({ speed: pick([1, 10, 60]) });
    else if (what === 'dollars') await town.addDollars({ cents: 1 + cents });
    else if (what === 'request') {
      const last = (await phone.said('request')).at(-1);
      if (last?.what === 'request' && !rides.includes(last.ride)) {
        const { terms, salt } = last.request;
        if (roll() < 0.2) await quietly('decline', town.decline({ ride: last.ride }));
        else {
          await quietly('accept', phone.act(last.ride, { call: 'accept_ride', fareCents: terms.fareCents, termsHash: termsHash(Buffer.from(salt, 'base64'), terms) }));
          rides.push(last.ride);
        }
      }
    }
    if (!id) continue;
    if (what === 'skip') await town.skip({ ride: id });
    if (what === 'digits') {
      const said = (await phone.said('digits')).filter((d) => d.ride === id).at(-1);
      await quietly('digits', phone.tell(id, { what: 'digits', digits: said?.what === 'digits' && roll() < 0.8 ? said.digits : '4071' }));
    }
    if (what === 'act') {
      const { state } = await phone.ride(id);
      const fitting = FITTING[state];
      if (state === 'panel' && roll() < 0.6) {
        await town.skip({ ride: id }); // nobody decides, so to the seventh day
        continue;
      }
      await quietly('act', phone.act(id, { call: fitting && roll() < 0.8 ? pick(fitting) : pick(EVERYTHING) }));
    }
    if (what === 'offer') {
      await quietly('both', town.send(await phone.sign([rideCall(me, id, { call: 'open_dispute', cents: cents + 1 }), rideCall(me, id, { call: 'make_offer', cents })])));
      await quietly('offer', phone.act(id, { call: 'make_offer', cents }));
      const { riderOfferCents, driverOfferCents, rider } = await phone.ride(id);
      const theirs = rider === me ? driverOfferCents : riderOfferCents;
      if (theirs !== null && roll() < 0.4) await quietly('accept_offer', phone.act(id, { call: 'accept_offer', cents: theirs }));
    }
    if (what === 'tell') {
      await quietly('tell', phone.tell(id, pick([
        { what: 'words', text: 'Hello' }, { what: 'problem', kind: 'lost_item', askedCents: null, words: 'Umbrella' }, { what: 'stopped', metersFromDropoff: 900 }, { what: 'wrong_digits' },
        { what: 'problem', kind: 'very_late', askedCents: 200, words: null }, ...(roll() < 0.15 ? [{ what: 'unsafe' } as const] : []),
      ])));
    }
  }
  for (const id of rides) {
    note((await phone.ride(id)).state);
    for (const how of await phone.settledBy(id)) note(`settled by ${how.split(' ')[0]}`);
  }
  return count;
}

describe('weeks of anything', () => {
  const seen = new Set<string>();
  const seeds = Array.from({ length: Number(process.env.TOWN_DICE ?? 4) }, (_, i) => i + 1);
  for (const seed of seeds) {
    it(`the town's record and the chain never differ, dice ${seed}`, async () => {
      const count = await anything(seed, 300);
      Object.keys(count).forEach((what) => seen.add(what));
      phone.close();
    });
  }
  it('every way to settle a ride without a panel came up', () => {
    expect([...seen].filter((what) => what.startsWith('settled by')).sort()).toEqual(
      ['agreement', 'cancel', 'clock', 'concession', 'fallback', 'rider'].map((how) => `settled by ${how}`),
    );
  });
});
