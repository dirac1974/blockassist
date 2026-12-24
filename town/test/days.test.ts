import { afterEach, describe, expect, it } from 'vitest';
import { rideCall } from '../../app/src/adapters/town/chain/rides';
import { termsHash } from '../../app/src/adapters/town/terms';
import { offline } from './beacons';
import { jury } from './jury';
import { dice, openPhone, type Phone } from './phone';

let phone: Phone;
afterEach(() => phone?.close());

const SIX_HOURS = 6 * 3600;
const EVERYTHING = ['cancel_ride', 'mark_arrived', 'start_trip', 'end_trip', 'confirm', 'concede', 'ask_panel'] as const;
const FITTING: Partial<Record<string, readonly (typeof EVERYTHING)[number][]>> = {
  on_the_way: ['mark_arrived'], arrived: ['start_trip'], in_trip: ['end_trip'], agreeing: ['ask_panel', 'concede'],
};

/**
 * Somebody who presses anything at any time, as rider, driver and neighbor, for weeks of town time. The town compares its own
 * record with the chain after every step and stops with 'broken' at the first difference, so getting to the end is the test.
 */
async function anything(seed: number, steps: number): Promise<Record<string, number>> {
  phone = await openPhone({}, seed, false, { problems: 6, ...(seed % 4 === 0 ? { beacons: offline } : {}) }); // every fourth time without internet
  const opened = await phone.now();
  const mine = new Map<string, { vote: number; salt: Uint8Array }>(); // votes that only the phone knows
  const cases: string[] = [];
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
  /** A whole ride without a detour, and mostly a problem after it. */
  async function wholeRide(): Promise<void> {
    await town.practice({ nextTrip: pick(['smooth', 'short', 'late']), speed: 1 });
    const id = await phone.takeRide();
    rides.push(id);
    if (roll() < 0.2) return;
    if (roll() < 0.8) await sixHours();
    const sent = await phone.act(id, { call: 'open_dispute', cents: 1 + Math.floor(roll() * 700) });
    note(`dispute ${sent.sent}`);
    await phone.pass(Math.ceil(roll() * 40));
    const { driverOfferCents } = await phone.ride(id);
    if (driverOfferCents !== null && roll() < 0.35) return quietly('accept_offer', phone.act(id, { call: 'accept_offer', cents: driverOfferCents }));
    if (roll() < 0.6) await quietly('ask_panel', phone.act(id, { call: 'ask_panel' }));
  }
  /** To the next full six hours, whose beacons are kept with the tests. Otherwise the 7-day rule decides. */
  const sixHours = async (): Promise<void> => phone.until(Math.ceil((await phone.now() - opened) / SIX_HOURS) * 6);

  /** Says yes, votes and opens when it is time, mostly. Otherwise lets time pass. */
  async function neighbor(ride: string): Promise<void> {
    const panel = (await phone.panel(ride))!;
    const seat = panel.reviewers.map(String).indexOf(me);
    const known = mine.get(ride);
    const what = roll();
    if (what < 0.25) return town.skip({ ride }).then(() => {});
    if (seat < 0 && what < 0.9 && panel.claimed[panel.invited.map(String).indexOf(me)]) return town.skip({ ride }).then(() => {});
    if (seat < 0) return quietly('claim', jury(phone, ride).claim());
    if (!known || what < 0.3) {
      const vote = { vote: Math.floor(roll() * 6), salt: Uint8Array.from({ length: 32 }, () => Math.floor(roll() * 256)) };
      const sent = await jury(phone, ride).seal(vote.vote, vote.salt);
      note(`seal ${sent.sent}`);
      if (sent.sent === 'done') mine.set(ride, vote);
    } else await quietly('open', jury(phone, ride).open(seat, known.vote, known.salt));
  }

  for (let i = 0; i < steps; i++) {
    const id = rides.length > 0 ? pick(rides.slice(-3)) : null;
    const cents = Math.floor(roll() * 900);
    let what = pick(['book', 'pass', 'pass', 'skip', 'digits', 'act', 'act', 'act', 'act', 'offer', 'offer', 'tell', 'online', 'trip', 'dollars', 'request', 'request', 'speed', 'case', 'case', 'neighbor', 'neighbor', 'neighbor', 'neighbor'] as const);
    if (what === 'book' && (await phone.cents(me)) > 40_00) {
      if (roll() < 0.4) rides.push(await phone.book());
      else await wholeRide();
    }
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
    else if (what === 'case') {
      await quietly('findCase', town.findCase().then((found) => {
        if (found.ride) cases.push(found.ride);
        return { sent: found.why ?? (found.ride ? 'invited' : 'not drawn') };
      }));
      if (roll() < 0.3) await town.skip({ ride: null });
    } else if (what === 'neighbor' && cases.length > 0) await neighbor(pick(cases.slice(-3)));
    if (!id) continue;
    if (what === 'skip') await town.skip({ ride: id });
    // Mostly what fits: digits for a car that waits, a problem after the ride.
    if (what === 'act' && roll() < 0.75) {
      const { state } = await phone.ride(id);
      if (state === 'arrived') what = 'digits';
      if (state === 'ended') what = 'offer';
    }
    if (what === 'act') {
      const { state } = await phone.ride(id);
      const fitting = FITTING[state];
      if (state === 'panel' && roll() < 0.6) {
        await town.skip({ ride: id }); // to the draw, the seats, the votes or the seventh day
        continue;
      }
      await quietly('act', phone.act(id, { call: fitting && roll() < 0.93 ? pick(fitting) : pick(EVERYTHING) }));
    }
    if (what === 'digits') {
      const said = (await phone.said('digits')).filter((d) => d.ride === id).at(-1);
      await quietly('digits', phone.tell(id, { what: 'digits', digits: said?.what === 'digits' && roll() < 0.8 ? said.digits : '4071' }));
    }
    if (what === 'offer') {
      if (roll() < 0.7 && (await phone.ride(id)).state === 'ended') await sixHours();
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
  for (const id of [...rides, ...cases]) {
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
      if (process.env.TOWN_COUNTS) process.stderr.write(`${seed} ${JSON.stringify(count)}\n`);
      Object.keys(count).forEach((what) => seen.add(what));
      phone.close();
    });
  }
  it('every way to settle a ride came up', () => {
    expect([...seen].filter((what) => what.startsWith('settled by')).sort()).toEqual(
      ['agreement', 'cancel', 'clock', 'concession', 'fallback', 'panel', 'rider'].map((how) => `settled by ${how}`),
    );
  });
});
