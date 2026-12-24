import { describe, expect, it } from 'vitest';
import { NotGenuine, decodeDollars, decodeRide } from '../../src/adapters/town/chain/accounts';
import { Reader, addressOf, fromBase64, u64 } from '../../src/adapters/town/chain/bytes';
import { decodeNews } from '../../src/adapters/town/chain/events';
import { messageBytes, type Instruction } from '../../src/adapters/town/chain/message';
import { JURY, RIDES, RIDES_CONFIG, RIDES_EVENTS, dollarsAddress, rideAddress } from '../../src/adapters/town/chain/programs';
import { bookRide, rideCall, toCents, toUnits, type RideCall } from '../../src/adapters/town/chain/rides';
import idl from '../../../contracts/idl/rides.json';
import juryIdl from '../../../contracts/idl/jury.json';
import { PEOPLE, STORIES, account, frame, story, tampered, type StoryName } from './recorded';

const { fees, mint, rider, driver } = PEOPLE;
const hash = new Uint8Array(32).fill(7);
const CALLS: RideCall[] = [
  { call: 'accept_ride', fareCents: 1420, termsHash: hash }, { call: 'cancel_ride' }, { call: 'mark_arrived' }, { call: 'start_trip' },
  { call: 'end_trip' }, { call: 'confirm' }, { call: 'concede' }, { call: 'ask_panel' },
  { call: 'open_dispute', cents: 500 }, { call: 'make_offer', cents: 200 }, { call: 'accept_offer', cents: 200 },
];

function matchesIdl(name: string, { program, accounts, data }: Instruction): void {
  const known = idl.instructions.find((i) => i.name === name)!;
  expect(program).toBe(idl.address);
  expect([...data.slice(0, 8)]).toEqual(known.discriminator);
  const flags = (a: { signer?: boolean; writable?: boolean }) => [!!a.signer, !!a.writable];
  expect(accounts.map((a) => [a.signs, a.changes])).toEqual(known.accounts.map(flags));
  known.accounts.forEach((a, i) => { if ('address' in a) expect(accounts[i]!.address).toBe(a.address); });
}

describe('calls of the rides program', () => {
  it('knows the same programs as the contracts', () => {
    expect([RIDES, JURY]).toEqual([idl.address, juryIdl.address]);
  });

  it.each(CALLS.map((c) => [c.call, c] as const))('%s has the accounts and the mark of the IDL', (name, what) => {
    const made = rideCall(rider, story('paid').ride, what);
    matchesIdl(name, made);
    expect(made.accounts.slice(0, 3).map((a) => a.address)).toEqual([rider, story('paid').ride, RIDES_EVENTS]);
  });

  it('book_ride has the accounts and the mark of the IDL, and says everything the person agreed to', () => {
    const { ride, vault, rideId } = story('paid');
    const made = bookRide({ payer: fees, rider, driver, mint, rideId, fareCents: 1420, termsHash: hash });
    matchesIdl('book_ride', made);
    expect(made.accounts.slice(0, 7).map((a) => a.address)).toEqual([fees, rider, RIDES_CONFIG, ride, mint, dollarsAddress(mint, rider), vault]);
    const r = new Reader(made.data.slice(8));
    expect([r.take(32), r.address(), r.u64(), r.take(32)]).toEqual([rideId, driver, 14_200_000n, hash]);
  });

  it('works out the addresses the program used', () => {
    for (const name of STORIES) {
      const { ride, vault, rideId } = story(name);
      expect(rideAddress(rider, rideId)).toBe(ride);
      expect(dollarsAddress(mint, ride)).toBe(vault);
    }
  });

  it('refuses amounts that are not whole cents', () => {
    expect(toUnits(1420)).toBe(14_200_000n);
    for (const wrong of [-1, 0.5, NaN, Infinity, 2 ** 53]) expect(() => toUnits(wrong)).toThrow(RangeError);
    expect(() => toCents(14_200_001n)).toThrow(RangeError);
    expect(() => u64(-1n)).toThrow(RangeError);
  });
});

describe('the message that is signed', () => {
  const blockhash = addressOf(new Uint8Array(32).fill(9));
  const ride = story('paid').ride;

  it('starts with the payer, then who signs, then what changes, then the rest', () => {
    const bytes = messageBytes(fees, blockhash, [rideCall(rider, ride, { call: 'confirm' })]);
    const r = new Reader(bytes);
    expect([r.u8(), r.u8(), r.u8(), r.u8()]).toEqual([2, 1, 2, 5]);
    expect([r.address(), r.address(), r.address(), r.address(), r.address()]).toEqual([fees, rider, ride, RIDES_EVENTS, RIDES]);
    expect(r.address()).toBe(blockhash);
    const mark = idl.instructions.find((i) => i.name === 'confirm')!.discriminator;
    expect([...r.take(bytes.length - 4 - 6 * 32)]).toEqual([1, 4, 4, 1, 2, 3, 4, 8, ...mark]);
  });

  it('writes lengths above 127 in two bytes', () => {
    const long: Instruction = { program: RIDES, accounts: [], data: new Uint8Array(300) };
    expect([...messageBytes(fees, blockhash, [long]).slice(-302, -300)]).toEqual([0xac, 0x02]);
  });
});

describe('reading a ride from its bytes', () => {
  it('sees every step of the recorded rides', () => {
    const states = (name: StoryName) => story(name).frames.map((f) => decodeRide(account(f.ride)).state);
    expect(states('paid')).toEqual(['booked', 'on_the_way', 'arrived', 'in_trip', 'ended', 'settled', 'settled']);
    expect(states('cancelled by the rider')).toEqual(['booked', 'on_the_way', 'cancelled', 'cancelled']);
    expect(states('seven days')).toEqual(['booked', 'on_the_way', 'arrived', 'in_trip', 'ended', 'agreeing', 'agreeing', 'panel', 'settled', 'settled', 'settled']);
  });

  it('reads who, how much, and when', () => {
    const { rideId, termsHash } = story('agreed');
    const ride = decodeRide(account(frame('agreed', 'make_offer').ride));
    expect(ride).toMatchObject({
      rider, driver, payer: fees, mint, rideId, termsHash, fareCents: 1420, settledAt: null, endedByTimeout: false,
      riderOfferCents: null, driverOfferCents: 300, highestDriverOfferCents: 300, riderDueCents: 0, driverDueCents: 0,
    });
    expect(ride.disputedAt! - ride.endedAt!).toBe(60);
    const settled = decodeRide(account(frame('agreed', 'accept_offer').ride));
    expect([settled.riderDueCents, settled.driverDueCents]).toEqual([300, 1120]);
  });

  it('finds the held fare in the vault until it is paid out', () => {
    const { ride, frames } = story('paid');
    expect(frames.map((f) => decodeDollars(account(f.vault), mint, ride))).toEqual([1420, 1420, 1420, 1420, 1420, 1420, 0]);
  });

  it('refuses whatever is not a genuine ride', () => {
    const real = account(frame('paid', 'end_trip').ride);
    const fareAt = 8 + 1 + 6 * 32;
    const refused = [
      { ...real, owner: JURY },
      { ...real, data: real.data.slice(0, 200) },
      { ...real, data: new Uint8Array() },
      tampered(real, 0, Uint8Array.of(1)), // another kind of account
      tampered(real, 8, Uint8Array.of(2)), // another layout
      tampered(real, fareAt + 8, Uint8Array.of(9)), // a state that does not exist
      tampered(real, fareAt, u64(14_200_001n)), // not whole cents
    ];
    for (const wrong of refused) expect(() => decodeRide(wrong)).toThrow(NotGenuine);
  });

  it('refuses the money account of somebody else, of another coin or another program', () => {
    const { ride } = story('paid');
    const real = account(frame('paid', 'book_ride').vault);
    expect(() => decodeDollars(real, mint, rider)).toThrow(NotGenuine);
    expect(() => decodeDollars(real, driver, ride)).toThrow(NotGenuine);
    expect(() => decodeDollars({ ...real, owner: RIDES }, mint, ride)).toThrow(NotGenuine);
  });
});

describe('what the program announced', () => {
  const newsOf = (name: StoryName, after: string) => frame(name, after).events.flatMap((e) => decodeNews(fromBase64(e)) ?? []);

  it('says who cancelled and how a fare was divided', () => {
    const { ride } = story('cancelled by the rider');
    expect(newsOf('cancelled by the rider', 'cancel_ride')).toEqual([
      { news: 'moved', ride, from: 'on_the_way', to: 'cancelled', by: rider, at: frame('cancelled by the rider', 'cancel_ride').at },
      { news: 'settled', ride, by: 'cancel', riderCents: 1420, driverCents: 0 },
    ]);
    expect(newsOf('driver gave in', 'concede').at(-1)).toMatchObject({ news: 'settled', by: 'concession', riderCents: 1420, driverCents: 0 });
    expect(newsOf('seven days', 'expireRideDisputeIx').at(-1)).toMatchObject({ news: 'settled', by: 'fallback', riderCents: 200, driverCents: 1220 });
    expect(newsOf('agreed', 'open_dispute').at(-1)).toMatchObject({ news: 'disputed', by: rider, askedCents: 500 });
    expect(newsOf('agreed', 'make_offer')).toEqual([{ news: 'offered', ride: story('agreed').ride, by: driver, refundCents: 300 }]);
  });

  it('passes over everything else, damaged announcements included', () => {
    const event = fromBase64(frame('paid', 'confirm').events[0]!);
    expect(decodeNews(event.slice(0, 40))).toBeNull();
    expect(decodeNews(event.slice(1))).toBeNull();
    expect(decodeNews(new Uint8Array())).toBeNull();
    expect(newsOf('paid', 'pay_out')).toEqual([]);
  });
});
