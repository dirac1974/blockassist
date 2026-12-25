import { describe, expect, it } from 'vitest';
import { toBase64 } from '../../src/adapters/town/chain/bytes';
import type { ChainRide } from '../../src/adapters/town/chain/accounts';
import { forgetRider, forgetRiders } from '../../src/adapters/town/forget';
import { merged } from '../../src/adapters/town/join';
import { choose, endRequest, freshPart, freshWorld, giveUp, putAway, type Case, type Entry, type Part, type World } from '../../src/adapters/town/world';
import { seeded } from '../sim/helpers';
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
    expect(both(world({ request: offer }), world({ entries: [ride({ account: account({ state: 'cancelled', settledAt: t + 1 }) })] })).request).toBeNull();
  });
  it('goes with the next save once it is answered, and not before', () => {
    const now = { time: t * 1000, wall: t * 1000, lost: false };
    const after = (change: Partial<Part>) => { const one = world({ request: structuredClone(offer), ...change }); forgetRiders(one, now); return one.request; };
    expect(after({})).toMatchObject({ id: 'ride' });
    expect(after({ entries: [ride({ account: asked, saidYes: true })] })).toMatchObject({ id: 'ride' });
    expect(after({ entries: [ride({ account: onTheWay })] })).toBeNull();
    expect(after({ givenUp: ['ride'] })).toBeNull();
  });
  it('is remembered once, however often it is over', () => {
    const one = world({ request: offer });
    endRequest(one, 'another');
    expect(one.request).toBe(offer);
    one.givenUp = [];
    endRequest(one);
    endRequest(one, 'ride');
    expect([one.request, one.givenUp]).toEqual([null, ['ride']]);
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

it('nothing from before somebody has started over is joined', () => {
  const fresh = world({}, { stamp: { revision: 1, by: 'b', life: 'another' } });
  expect(both(fresh, world({ entries: [ride()], givenUp: ['x'] }))).toBe(fresh);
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
  it('stands as the newer tab has it if the town has told them different pasts, whatever was read with it', () => {
    const [one, other] = [account({ state: 'on_the_way', acceptedAt: t + 1 }), account({ state: 'in_trip', acceptedAt: t + 2, arrivedAt: t + 3, startedAt: t + 4 })];
    expect(theRide({ account: one }, { account: other }).account).toBe(one);
    expect(theRide({ account: other }, { account: one }).account).toBe(other);
    const [five, seven] = [5, 7].map((riderOfferCents) => account({ state: 'agreeing', acceptedAt: t + 1, arrivedAt: t + 2, startedAt: t + 3, endedAt: t + 4, disputedAt: t + 5, riderOfferCents }));
    expect(theRide({ account: five! }, { account: seven! }).account).toBe(five); // the times do not say which offer was the last
    expect(theRide({ account: seven! }, { account: five! }).account).toBe(seven);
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
  });
  it('that was taken out because there are many does not return from a tab that has slept, and is not thanked for again', () => {
    const slept = world({ cases: [one({ ballot })], creditCents: 100 });
    const tidy = world({ cases: [], givenUp: ['case'], creditCents: 1200 });
    for (const [newer, older] of [[tidy, slept], [slept, tidy]] as const) expect(both(newer, older).cases).toEqual([]);
    expect(both(tidy, slept).creditCents).toBe(1200);
  });
  it('gives the thanks also if only the older tab had the answer and it is over by now', () => {
    expect(cases({}, { ballot, closed: true }).creditCents).toBe(cases({}, { ballot }).creditCents);
  });
  it('keeps what is known of its draw', () => {
    expect(cases({ numbers: { 0: 'a' } }, { numbers: { 1: 'b' }, noDraw: 'few' as Case['noDraw'] }).cases).toMatchObject([{ numbers: { 0: 'a', 1: 'b' }, noDraw: 'few' }]);
  });
  it('is closed for both, and stands where it is further', () => {
    expect(cases({}, { closed: true, tooEarly: true, account: disputed })).toMatchObject({ cases: [{ closed: true, tooEarly: true, account: disputed }] });
  });
});

describe('a booking that one tab has given up', () => {
  const [unsent, sent, onChain] = [{ account: null }, { account: null, sent: true as const }, { account: asked, sent: true as const }].map((change) => ride({ side: 'rider', ...change }));
  it('is gone if neither of the two has sent it', () => {
    for (const [a, b] of [[{ entries: [unsent!] }, { givenUp: ['ride'] }], [{ entries: [unsent!] }, { entries: [unsent!], givenUp: ['ride'] }]]) {
      for (const all of [both(world(a), world(b)), both(world(b), world(a))]) expect(all.entries).toEqual([]);
    }
  });
  it('stays if one of them has sent it, whoever is newer and whoever has given it up: the money has left', () => {
    for (const known of [sent!, onChain!]) for (const [a, b] of [
      [{ entries: [unsent!] }, { entries: [known], givenUp: ['ride'] }],
      [{ entries: [unsent!], givenUp: ['ride'] }, { entries: [known] }],
      [{ givenUp: ['ride'] }, { entries: [known] }],
    ]) for (const all of [both(world(a), world(b)), both(world(b), world(a))]) expect(all.entries).toMatchObject([{ id: 'ride', sent: true, account: known.account }]);
  });
});

it('three tabs that do and hear things in any order lose no ride, bring nothing back, thank nobody twice, and end up the same', () => {
  const steps = [asked, onTheWay, driving, ended];
  for (let seed = 1; seed <= 400; seed += 1) {
    const dice = seeded(seed);
    const pick = <T>(from: readonly T[]): T | undefined => from[Math.floor(dice() * from.length)];
    const tabs = [world(), world(), world()].map((w) => structuredClone(w));
    const [sent, tidied, over, answered] = [new Set<string>(), new Set<string>(), new Set<string>(), new Set<string>()];
    const hear = (to: number, from: number, newer: boolean): void => {
      const [one, other] = [tabs[to]!, tabs[from]!];
      tabs[to] = structuredClone(newer ? both(one, other) : both(other, one)); // each tab has a copy of its own
    };
    for (let n = 0; n < 40; n += 1) {
      const [at, name] = [Math.floor(dice() * 3), `${seed}/${n}`];
      const mine = tabs[at]!;
      const [entry, open] = [pick(mine.entries), pick(mine.cases)];
      switch (Math.floor(dice() * 10)) {
        case 0: mine.entries.push(ride({ id: name, side: 'rider', account: null })); break;
        case 1: if (entry) { entry.sent = true; sent.add(entry.id); } break;
        case 2: if (entry) giveUp(mine, entry.id); break;
        case 3: if (entry?.sent) entry.account = steps[Math.min(steps.length - 1, steps.indexOf(entry.account ?? '') + 1)]!; break;
        case 4: mine.request = ride({ id: name, account: asked }); break;
        case 5: if (mine.request) { over.add(mine.request.id); endRequest(mine); } break;
        case 6: if (!open || dice() < 0.5) mine.cases.push({ id: name, round: 0, file: null, account: driving, announced: { disputed: null, offers: [], settled: null }, ballot: null, left: false, panels: [], numbers: {}, noDraw: null }); else if (!open.ballot && !answered.has(open.id)) { open.ballot = { vote: 1, salt: '' }; mine.creditCents += 100; answered.add(open.id); } break;
        case 7: if (open?.ballot) open.closed = true; break;
        case 8: if (open?.closed) { mine.cases = mine.cases.filter((c) => c !== open); mine.givenUp = [...mine.givenUp, open.id]; tidied.add(open.id); } break; // as tidy() in neighbor.ts does
        default: hear(at, (at + 1 + Math.floor(dice() * 2)) % 3, dice() < 0.5);
      }
    }
    for (const [to, from] of [[0, 1], [0, 2], [1, 0], [2, 0], [0, 1], [0, 2], [1, 0], [2, 0]] as const) hear(to, from, to === 0); // until nobody has anything new
    const story = `dice ${seed}`;
    for (const tab of tabs) {
      expect([...sent].filter((id) => !tab.entries.some((e) => e.id === id)), `${story}: a sent ride is lost`).toEqual([]);
      expect(tab.cases.filter((c) => tidied.has(c.id)), `${story}: an old case is back`).toEqual([]);
      expect(over.has(tab.request?.id ?? ''), `${story}: an offer is back`).toBe(false);
      expect(tab.creditCents, `${story}: thanked twice`).toBeLessThanOrEqual(answered.size * 100);
      if (tidied.size === 0) expect(tab.creditCents, `${story}: not thanked`).toBe(answered.size * 100);
    }
    const known = (tab: World) => JSON.stringify([tab.entries.map((e) => [e.id, e.sent, e.account]).sort(), tab.cases.map((c) => [c.id, c.ballot, c.closed]).sort(), tab.creditCents, tab.request?.id]);
    expect([known(tabs[1]!), known(tabs[2]!)], `${story}: the tabs differ`).toEqual([known(tabs[0]!), known(tabs[0]!)]);
  }
});
