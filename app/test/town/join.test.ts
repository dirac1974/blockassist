import { describe, expect, it } from 'vitest';
import { toBase64 } from '../../src/adapters/town/chain/bytes';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { forgetRider } from '../../src/adapters/town/forget';
import { merged } from '../../src/adapters/town/join';
import { choose, freshPart, freshWorld, putAway, type Case, type Entry, type Part, type World } from '../../src/adapters/town/world';
import { createFakeTown, rideData } from './fakeTown';

// What the tables in join.ts say, one rule at a time: what only the older of two tabs knows, and what must not come back.

const town = createFakeTown();
const booked = town.rides.get(town.book(town.rider, { rideId: new Uint8Array(32).fill(1), driver: town.driver, fareCents: 950, termsHash: new Uint8Array(32) }))!;
const account = (change: Partial<ChainRide> = {}): string => toBase64(rideData({ ...booked, ...change }));
const t = booked.bookedAt;
const [asked, onTheWay, driving, ended] = [
  account(), account({ state: 'on_the_way', acceptedAt: t + 1 }), account({ state: 'in_trip', acceptedAt: t + 1, arrivedAt: t + 2, startedAt: t + 3 }),
  account({ state: 'ended', acceptedAt: t + 1, arrivedAt: t + 2, startedAt: t + 3, endedAt: t + 4 }),
];
const disputed = account({ state: 'agreeing', acceptedAt: t + 1, arrivedAt: t + 2, startedAt: t + 3, endedAt: t + 4, disputedAt: t + 5 });

const { told } = town.request();
const ride = (change: Partial<Entry> = {}): Entry => ({
  id: 'ride', side: 'driver', rideId: '', terms: told.terms, salt: told.salt, route: told.route, approach: told.approach, rider: told.rider, quote: { totalCents: 950, meters: 1, seconds: 1, lines: [] },
  number: null, account: onTheWay, heldCents: 950, announced: { disputed: null, offers: [], settled: null }, drive: null, heard: null, heardN: 0, answeredN: 0, checked: null, wrongDigits: 0,
  report: null, said: [], stoppedAt: null, intent: null, tells: [], seen: false, panels: [], numbers: {}, noDraw: null, ...change,
} as unknown as Entry);
const at = { number: 77 } as World['town'];
const world = (change: Partial<Part> = {}, more: Partial<World> = {}): World => ({
  ...freshWorld({ revision: 1, by: 'a', life: 'x' }), signedIn: 'ana', accounts: [{ id: 'ana', contact: '', known: '', address: 'key', part: null }], town: at, desk: { online: true, at: [0, 0] }, ...change, ...more,
});
/** Joined, and joined once more with each of the two, which must change nothing, or the tabs would go on for ever. */
function both(newer: World, older: World): World {
  const all = merged(newer, older);
  expect([merged(all, newer), merged(all, older)].map((again) => again === all)).toEqual([true, true]);
  expect(merged(merged(older, all), all)).toEqual(merged(older, all));
  return all;
}
const theRide = (newer: Partial<Entry>, older: Partial<Entry>): Entry => both(world({ entries: [ride(newer)] }), world({ entries: [ride(older)] })).entries[0]!;

describe('an offer', () => {
  const offer = ride({ account: asked });
  it('that the older tab has answered is gone, and stays gone', () => {
    const [open, answered] = [world({ request: offer }), world({ givenUp: ['ride'] })];
    for (const all of [both(open, answered), both(answered, open)]) expect([all.request, all.givenUp]).toEqual([null, ['ride']]);
  });
  it('is over once the chain has the yes, and not before: until then it can fail', () => {
    expect(both(world({ request: offer }), world({ entries: [ride()] })).request).toBeNull();
    expect(both(world({ request: offer }), world({ entries: [ride({ account: asked, saidYes: true, ended: 5 })] })).request).toBe(offer);
  });
  it('that only the older tab has heard of is kept, but for nobody who has stopped', () => {
    expect(both(world(), world({ request: offer })).request).toBe(offer);
    const off = { desk: { online: false, at: [0, 0] as [number, number] }, chosen: { desk: 9 } };
    expect(both(world({ request: offer }), world(off))).toMatchObject({ request: null, desk: { online: false } });
    expect(both(world(off), world({ request: offer }))).toMatchObject({ request: null, desk: { online: false } });
  });
});

describe('what the person has set', () => {
  it('counts where it was set last, not where more was saved', () => {
    const [before, after] = [world(), world()];
    choose(before, 'nextTrip', 'cancel' as Part['nextTrip'], 10);
    choose(after, 'nextTrip', 'smooth', 20);
    choose(before, 'me', { firstName: 'Bea' } as Part['me'], 30);
    for (const all of [both(before, after), both(after, before)]) expect([all.nextTrip, all.me?.firstName, all.chosen]).toEqual(['smooth', 'Bea', { nextTrip: 20, me: 30 }]);
  });
  it('also if the clock on the wall was set back in between', () => {
    const part = freshPart();
    choose(part, 'nextTrip', 'smooth', 100);
    choose(part, 'nextTrip', 'smooth', 50);
    expect(part.chosen.nextTrip).toBe(101);
  });
  it('puts nobody online who has signed out', () => {
    const here = world({ request: ride({ account: asked }), chosen: { desk: 50 } });
    const out = structuredClone(here);
    out.chosen = {};
    putAway(out);
    expect(both(out, here).accounts[0]!.part).toMatchObject({ desk: { online: false }, request: null });
  });
});

describe('a ride that both tabs know', () => {
  it('stands where it is further on the chain, with all that was read with it', () => {
    const later = { account: ended, heldCents: 1, readAt: 7, panels: ['p'], announced: { disputed: null, offers: [], settled: null } };
    expect(theRide({}, later)).toMatchObject(later);
    expect(theRide(later, {})).toMatchObject(later);
  });
  it('brings the money with it, unless the newer tab knows more of another ride', () => {
    const [late, early] = [ride({ account: ended }), ride()];
    expect(both(world({ entries: [early], freeCents: 1 }), world({ entries: [late], freeCents: 2, added: [{ at: 1, cents: 1 }] }))).toMatchObject({ freeCents: 2, added: [{ cents: 1 }] });
    const other = ride({ id: 'other' });
    expect(both(world({ entries: [early, other], freeCents: 1 }), world({ entries: [late], freeCents: 2 })).freeCents).toBe(1);
  });
  it('has lost its rider in both tabs if one of them has erased them', () => {
    const erased = ride();
    forgetRider(erased, false);
    for (const [a, b] of [[{ account: driving }, erased], [erased, { account: driving }]] as const) {
      const text = JSON.stringify(theRide(a, b));
      for (const secret of [told.rider.firstName, told.salt, told.terms.pickup.name, told.terms.dropoff.name]) expect(text).not.toContain(secret);
    }
  });
  it('was seen, and its end was measured, in whichever tab', () => {
    expect(theRide({}, { seen: true, stoppedAt: 0 })).toMatchObject({ seen: true, stoppedAt: 0 });
    expect(theRide({ seen: true, stoppedAt: 5 }, { stoppedAt: 9 })).toMatchObject({ seen: true, stoppedAt: 5 });
  });
  it('keeps what is known of its draw', () => {
    expect(theRide({ numbers: { 0: 'a' } }, { numbers: { 1: 'b' }, noDraw: 'few' as Entry['noDraw'] })).toMatchObject({ numbers: { 0: 'a', 1: 'b' }, noDraw: 'few' });
  });
});

describe('a problem and the person’s own words', () => {
  const problem = (askedCents: number | null) => ({ report: { kind: 'lost_item', by: 'driver', askedCents, at: 5 } as Entry['report'], said: [{ by: 'driver' as const, at: 5, words: null }] });
  it('are kept: the town never tells them back', () => {
    expect(theRide({}, problem(null))).toMatchObject(problem(null));
    expect(theRide({ said: [{ by: 'rider', at: 9, words: null }] }, { said: [{ by: 'driver', at: 5, words: null }, { by: 'rider', at: 7, words: null }] }).said.map((s) => [s.by, s.at])).toEqual([['driver', 5], ['rider', 9]]);
  });
  it('about money only while it is being sent, or once the chain has it', () => {
    const intent = { call: { call: 'open_dispute', cents: 5 }, decidedAt: 10 } as Entry['intent'];
    expect(theRide({}, { ...problem(5), intent })).toMatchObject(problem(5));
    expect(theRide({}, { ...problem(5), account: disputed })).toMatchObject(problem(5));
    expect(theRide({ ended: 10 }, { ...problem(5), intent })).toMatchObject({ report: null, said: [] }); // it did not get through
    expect(theRide({}, problem(5))).toMatchObject({ report: null, said: [] });
  });
});

describe('a case of others', () => {
  const one = (change: Partial<Case> = {}): Case => ({ id: 'case', round: 0, file: null, account: ended, announced: { disputed: null, offers: [], settled: null }, ballot: null, left: false, panels: [], numbers: {}, noDraw: null, ...change });
  const ballot = { vote: 1, salt: '' };
  const cases = (a: Partial<Case>, b: Partial<Case>) => both(world({ cases: [one(a)], creditCents: 100 }), world({ cases: [one(b)], creditCents: 200 }));
  it('is not asked again after the person has stepped aside, but an answer counts', () => {
    expect(cases({}, { left: true }).cases[0]!.left).toBe(true);
    expect(cases({ left: true }, { ballot }).cases[0]).toMatchObject({ left: false, ballot });
  });
  it('gives the thanks once for each answer', () => {
    const once = cases({}, { ballot });
    expect(once.cases[0]!.ballot).toBe(ballot);
    expect(once.creditCents).toBeGreaterThan(100);
    expect(cases({ ballot }, { ballot }).creditCents).toBe(100);
    expect(both(world({ creditCents: 100 }), world({ cases: [one({ ballot })] })).creditCents).toBe(once.creditCents);
    expect(both(world({ creditCents: 100 }), world({ cases: [one({ ballot, closed: true })] })).creditCents).toBe(100); // taken out because there are many
  });
  it('is closed for both, and stands where it is further', () => {
    expect(cases({}, { closed: true, tooEarly: true, account: disputed })).toMatchObject({ cases: [{ closed: true, tooEarly: true, account: disputed }] });
  });
});
