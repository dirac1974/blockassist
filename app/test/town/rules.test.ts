import { describe, expect, it } from 'vitest';
import { refundFor } from '@blockassist/core';
import type { DriverFound, NewsItem, Step } from '../../../town/protocol';
import { announcedIn } from '../../src/adapters/town/announced';
import { messageFor } from '../../src/adapters/town/calls';
import { NotGenuine, type ChainRide } from '../../src/adapters/town/chain/accounts';
import { addressBytes, u64, type Address } from '../../src/adapters/town/chain/bytes';
import { JURY, RIDES } from '../../src/adapters/town/chain/programs';
import { toUnits } from '../../src/adapters/town/chain/rides';
import { checkFound, checkHello, checkNews, checkRequest, checkRide, checkTown, genesisOf, goesOnFrom } from '../../src/adapters/town/genuine';
import { createLink } from '../../src/adapters/town/link';
import type { Entry } from '../../src/adapters/town/world';
import { createFakeTown, eventData, someone } from './fakeTown';

// Every check by itself. In the app some of them are second locks: what they refuse, another check refuses as well.

const town = createFakeTown();
const truth = async <T>(call: string, ask: object = {}): Promise<T> =>
  ((await (await town.fetch('', { body: JSON.stringify({ call, ask }) } as never)).json()) as { ok: T }).ok;
const me = someone('Omar');
const joined = await truth<Parameters<typeof checkTown>[0]>('join', { me });
const { ride: id, told } = town.request();
const chain = (): ChainRide => ({ ...town.rides.get(id)! });

describe('the town', () => {
  it('speaks this version, for these two programs', () => {
    checkHello({ protocol: 1, rides: RIDES, jury: JURY });
    expect(() => checkHello({ protocol: 2 as 1, rides: RIDES, jury: JURY })).toThrow('Another version');
    expect(() => checkHello({ protocol: 1, rides: someone('x'), jury: JURY })).toThrow('Other programs');
    expect(() => checkHello({ protocol: 1, rides: RIDES, jury: someone('x') })).toThrow('Other programs');
  });

  it.each([
    [{ mint: 'dollars' }, 'Keys'], [{ payer: 'somebody' }, 'Keys'], [{ payer: me }, 'Keys'], [{ mint: RIDES }, 'Keys'],
    [{ genesis: genesisOf(78) }, 'network'], [{ number: 0, genesis: genesisOf(0) }, 'number'], [{ screenOffset: 0.5 }, 'offset'],
    [{ clock: { now: 0, rate: 1, until: null, speed: 1 as const } }, 'clock'],
  ])('is refused with %o', (change, why) => {
    checkTown(joined, me);
    expect(() => checkTown({ ...joined, ...change }, me)).toThrow(why);
  });

  it.each(['http://192.168.1.20/town', 'https://example.com/town', 'http://localhost.example.com/town', 'http://[::1]:4300/town'])('is never looked for elsewhere: %s', (url) => {
    expect(() => createLink(url, town.fetch)).toThrow('on this computer');
  });
});

describe('a ride', () => {
  it.each([
    [{ rideId: new Uint8Array(32) }, 'another address'], [{ driver: someone('x') }, 'Other people'], [{ mint: someone('x') }, 'Other money'], [{ fareCents: 951 }, 'Another fare'],
    [{ termsHash: new Uint8Array(32) }, 'Other terms'],
  ])('is not taken over with %o', (change, why) => {
    checkRide(chain(), told, town.mint);
    expect(() => checkRide({ ...chain(), ...change }, told, town.mint)).toThrow(why);
  });
  it('is not taken over with a rider who is not the one of the terms', () => { // a second lock: the hash of the terms names the rider too
    expect(() => checkRide(chain(), { ...told, terms: { ...told.terms, rider: someone('x') } }, town.mint)).toThrow('Other people');
  });

  it('is asked for only as it is booked: for this person, not taken back, with its number and the fare held', () => {
    const { fareCents } = chain();
    checkRequest(told, chain(), fareCents, me, town.mint);
    expect(() => checkRequest(told, chain(), fareCents, someone('x'), town.mint)).toThrow('Not for this person');
    expect(() => checkRequest(told, { ...chain(), state: 'cancelled' }, fareCents, me, town.mint)).toThrow('Not asked any more');
    expect(() => checkRequest({ ...told, rideId: 'AAAA' }, chain(), fareCents, me, town.mint)).toThrow('Another number');
    expect(() => checkRequest(told, chain(), fareCents - 1, me, town.mint)).toThrow('not held');
    expect(() => checkRequest({ ...told, route: { ...told.route, seconds: 1 } }, chain(), fareCents, me, town.mint)).toThrow('Another way');
    expect(() => checkRequest(null as never, chain(), fareCents, me, town.mint)).toThrow('Not a request');
    expect(() => checkRequest({ ...told, rider: { firstName: 'Rosa' } as never }, chain(), fareCents, me, town.mint)).toThrow('Not a request');
  });
});

describe('a ride only goes on', () => {
  const now: ChainRide = {
    ...chain(), state: 'agreeing', acceptedAt: 1, arrivedAt: 2, startedAt: 3, endedAt: 4, disputedAt: 5, riderOfferCents: 600, driverOfferCents: 200, highestDriverOfferCents: 300,
  };
  const paid: ChainRide = { ...now, state: 'settled', settledAt: 9 };
  it.each<[string, ChainRide, Partial<ChainRide>]>([
    ['the same', now, {}], ['another offer', now, { driverOfferCents: 100 }], ['a higher offer', now, { driverOfferCents: 400, highestDriverOfferCents: 400 }], ['neighbors', now, { state: 'panel' }], ['the end', now, { state: 'settled', settledAt: 9 }],
  ])('to %s', (_what, from, change) => { expect(goesOnFrom(from, { ...from, ...change })).toBe(true); });
  it.each<[string, ChainRide, Partial<ChainRide>]>([
    ['an earlier state', now, { state: 'ended' }], ['a step undone', now, { disputedAt: null }], ['a step at another time', now, { startedAt: 2 }], ['another booking', now, { bookedAt: 1 }],
    ['an offer taken back', now, { riderOfferCents: null }], ['a lower highest offer', now, { highestDriverOfferCents: 200 }], ['another end', paid, { state: 'cancelled' }], ['no end', paid, { state: 'panel' }],
  ])('and not to %s', (_what, from, change) => { expect(goesOnFrom(from, { ...from, ...change })).toBe(false); });
});

describe('a message', () => {
  const entry = { ...told, id, side: 'driver' } as unknown as Entry;
  it('is made only for the network of this town and for the person who signs', () => {
    expect(messageFor(entry, { call: 'accept_ride' }, joined, me, someone('block')).length).toBeGreaterThan(0);
    expect(() => messageFor(entry, { call: 'accept_ride' }, { ...joined, genesis: genesisOf(78) }, me, someone('block'))).toThrow('Another network');
    expect(() => messageFor(entry, { call: 'accept_ride' }, joined, someone('x'), someone('block'))).toThrow('somebody else');
  });
});

describe('what is saved', () => {
  it.each<[string, (found: DriverFound) => unknown]>([
    ['no driver address', (f) => ({ ...f, driver: 'nope' })], ['the person themselves', (f) => ({ ...f, driver: me })], ['no car', (f) => ({ ...f, person: { ...f.person, car: null } })],
    ['no name', (f) => ({ ...f, person: { ...f.person, firstName: { a: 1 } } })], ['no way', (f) => ({ ...f, approach: null })], ['odd points', (f) => ({ ...f, approach: { points: 'x', meters: 'a', seconds: 'b' } })],
    ['no minutes', (f) => ({ ...f, pickupMinutes: 'soon' })], ['half minutes', (f) => ({ ...f, pickupMinutes: 1.5 })],
  ])('is no driver with %s', async (_what, change) => {
    const found = await truth<DriverFound>('findDriver');
    checkFound(found, me);
    expect(() => checkFound(change(found) as DriverFound, me)).toThrow(NotGenuine);
  });

  const said = { n: 1, at: 1_800_000_000_000, ride: id };
  it.each([
    { what: 'words', words: null }, { what: 'words', words: { en: 'a' } }, { what: 'problem', kind: 'made_up', askedCents: 1, words: null }, { what: 'problem', kind: 'toString', askedCents: 1, words: null },
    { what: 'problem', kind: 'very_late', askedCents: 'x', words: null }, { what: 'problem', kind: 'very_late', askedCents: 1, words: { en: { a: 1 }, es: null } }, { what: 'stopped', metersFromDropoff: 'far' },
    { what: 'digits', digits: null }, { what: 'digits', digits: '1'.repeat(1000) }, { what: 'digits_checked' }, { what: 'drives', to: 'pickup', drive: null },
    { what: 'stopped', metersFromDropoff: 1, at: 'never' }, { what: 'stopped', metersFromDropoff: 1, n: 'x' },
  ])('is no news like %o', (item) => {
    expect(() => checkNews({ ...said, ...item } as never)).toThrow(NotGenuine);
  });
  it.each([
    { what: 'words', words: { en: 'a', es: 'b' } }, { what: 'problem', kind: 'very_late', askedCents: null, words: null }, { what: 'stopped', metersFromDropoff: 0 }, { what: 'stopped', metersFromDropoff: null },
    { what: 'digits', digits: '1 2 3 4' }, { what: 'digits_checked', right: false, triesLeft: 4 }, { what: 'request_gone' }, { what: 'something_new' },
  ])('is news like %o', (item) => { checkNews({ ...said, ...item } as unknown as NewsItem); });
});

describe('how a ride ended', () => {
  const HOW = ['cancel', 'rider', 'clock', 'agreement', 'panel', 'fallback', 'concession'] as const;
  const { rider, driver, fareCents: fare } = chain(); // 950
  const number = (cents: number) => u64(toUnits(cents));
  const over = { settledAt: 9, acceptedAt: 1, startedAt: 2, endedAt: 3 };
  const disputed = { ...over, disputedAt: 4, highestDriverOfferCents: 300, driverOfferCents: 200, riderOfferCents: 600 };
  function ended(how: (typeof HOW)[number], riderCents: number, ride: Partial<ChainRide>, by: Address = town.payer): () => unknown {
    const account = { ...chain(), state: 'settled' as const, ...ride };
    const steps: Step[] = [];
    const add = (...events: string[]) => steps.push({ at: 0, signature: '', events });
    if (account.disputedAt !== null) add(eventData('DisputeOpened', id, addressBytes(rider), number(700)));
    if (account.riderOfferCents !== null) add(eventData('OfferMade', id, addressBytes(rider), number(account.riderOfferCents)));
    if (account.driverOfferCents !== null) add(eventData('OfferMade', id, addressBytes(driver), number(account.driverOfferCents)));
    add(eventData('RideMoved', id, Uint8Array.of(4, 7), addressBytes(by), u64(9n)), eventData('RideSettled', id, Uint8Array.of(HOW.indexOf(how)), number(riderCents), number(fare - riderCents)));
    return () => announcedIn(steps, id, account);
  }
  const cancelled = { state: 'cancelled' as const, settledAt: 9 };

  it.each<[string, () => unknown]>([
    ['cancelled: everything back', ended('cancel', fare, cancelled)], ['all good', ended('rider', 0, over)], ['by the clock', ended('clock', 0, over)],
    ['the offer of the driver', ended('agreement', 200, disputed)], ['the offer of the rider', ended('agreement', 600, disputed)],
    ['neighbors: a half', ended('panel', 475, disputed)], ['neighbors: between a quarter and a half', ended('panel', refundFor(fare, 3750), disputed)],
    ['the fixed rule: the highest offer', ended('fallback', 300, disputed)], ['the fixed rule: no offer', ended('fallback', 0, { ...disputed, highestDriverOfferCents: null, driverOfferCents: null })],
    ['the fixed rule: it never started', ended('fallback', fare, { ...disputed, startedAt: null })],
    ['the driver gave in', ended('concession', fare, disputed, driver)], ['the rider gave in', ended('concession', 0, disputed, rider)],
  ])('divides the fare as the program does: %s', (_name, read) => { expect(read()).toMatchObject({ settled: { at: 0 } }); });

  it.each<[string, () => unknown]>([
    ['cancelled, and the driver has it all', ended('cancel', 0, cancelled)], ['cancelled after the start', ended('cancel', fare, { ...over, ...cancelled })], ['cancelled, but the ride is settled', ended('cancel', fare, over)],
    ['all good, and something goes back', ended('rider', 1, over)], ['by the clock, and something goes back', ended('clock', 500, over)], ['all good in the middle of a problem', ended('rider', 0, disputed)],
    ['an agreement on what nobody offered', ended('agreement', 300, disputed)], ['neighbors who chose something else', ended('panel', 476, disputed)], ['neighbors without a problem', ended('panel', 475, over)],
    ['the fixed rule with the last offer', ended('fallback', 200, disputed)], ['the driver gave in, and keeps something', ended('concession', 900, disputed, driver)],
    ['the rider gave in, and gets something', ended('concession', fare, disputed, rider)], ['somebody else gave in', ended('concession', 0, disputed)],
  ])('believes no other division: %s', (_name, read) => { expect(read).toThrow(NotGenuine); });
});
