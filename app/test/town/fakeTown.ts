import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { quoteFare, type Needs } from '@blockassist/core';
import type { Base64, Call, Calls, Clock, ErrorCode, NewsItem, Sent, Step, Terms, Told, TownDriver } from '../../../town/protocol';
import { CHAIN_STATES, type ChainRide, type ChainState } from '../../src/adapters/town/chain/accounts';
import { Reader, addressBytes, addressOf, fromBase64, join, toBase64, u64, utf8, type Address } from '../../src/adapters/town/chain/bytes';
import { JURY, RIDES, TOKEN, dollarsAddress, rideAddress } from '../../src/adapters/town/chain/programs';
import { toCents, toUnits } from '../../src/adapters/town/chain/rides';
import { genesisOf } from '../../src/adapters/town/genuine';
import type { Fetch } from '../../src/adapters/town/link';
import { termsHash } from '../../src/adapters/town/terms';
import { PLACE } from '../sim/helpers';

ed.hashes.sha512 = sha512;

// A town in a few lines, to lie with. It checks signatures and keeps rides, money and announcements in the programs'
// own layout, but knows only the plain course of a ride. What the programs really do is tested in live.test.ts.

export const someone = (name: string): Address => addressOf(sha256(utf8(name)));
const mark = (text: string) => sha256(utf8(text)).slice(0, 8);
const i64 = (seconds: number | null) => u64(BigInt(seconds ?? 0));
const maybe = (cents: number | null) => (cents === null ? Uint8Array.of(0) : join(Uint8Array.of(1), u64(toUnits(cents))));

export const rideData = (r: ChainRide): Uint8Array => join(
  mark('account:Ride'), Uint8Array.of(1), addressBytes(r.rider), addressBytes(r.driver), addressBytes(r.payer), r.rideId, r.termsHash, addressBytes(r.mint),
  u64(toUnits(r.fareCents)), Uint8Array.of(CHAIN_STATES.indexOf(r.state)), i64(r.bookedAt), i64(r.acceptedAt), i64(r.arrivedAt), i64(r.startedAt), i64(r.endedAt),
  Uint8Array.of(r.endedByTimeout ? 1 : 0), i64(r.disputedAt), i64(r.settledAt), maybe(r.riderOfferCents), maybe(r.driverOfferCents), maybe(r.highestDriverOfferCents),
  u64(toUnits(r.riderDueCents)), u64(toUnits(r.driverDueCents)), new Uint8Array(8),
);
export const dollarsData = (mint: Address, owner: Address, cents: number): Uint8Array => join(addressBytes(mint), addressBytes(owner), u64(toUnits(cents)), new Uint8Array(93));

/** An announcement of the rides program. */
export const eventData = (name: string, ride: Address, ...parts: Uint8Array[]): Base64 => toBase64(join(EVENT, mark(`event:${name}`), addressBytes(ride), ...parts));
const EVENT = Uint8Array.of(0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d);
const HOW = ['cancel', 'rider', 'clock', 'agreement', 'panel', 'fallback', 'concession'] as const;
const CALLS = ['book_ride', 'accept_ride', 'cancel_ride', 'mark_arrived', 'start_trip', 'end_trip', 'confirm', 'open_dispute', 'make_offer', 'concede'] as const;

const person = (id: Address, firstName: string) => ({ id, firstName, photo: null, ridesCompleted: 3, ridesAllGood: 3 });

interface Signed { payer: Address; signers: number; programs: Address[]; call: string; ride: Address; args: Reader }
/** Reads a message as the network would. */
export function readMessage(bytes: Uint8Array): Signed {
  const r = new Reader(bytes);
  const [signers] = [r.u8(), r.u8(), r.u8()];
  const keys = Array.from({ length: r.u8() }, () => r.address());
  r.address(); // the blockhash
  const programs: Address[] = [];
  let ride = '', call = '', args = new Reader(new Uint8Array());
  for (let left = r.u8(); left > 0; left -= 1) {
    programs.push(keys[r.u8()]!);
    const used = Array.from({ length: r.u8() }, () => keys[r.u8()]!);
    const data = r.take(r.u8());
    call = CALLS.find((name) => toBase64(mark(`global:${name}`)) === toBase64(data.slice(0, 8))) ?? '';
    ride = used[call === 'book_ride' ? 3 : 1]!;
    args = new Reader(data.slice(8));
  }
  return { payer: keys[0]!, signers: signers!, programs, call, ride, args };
}

type Lie = <C extends Call>(call: C, ask: Calls[C]['ask'], truth: Calls[C]['answer']) => Calls[C]['answer'];
export type FakeTown = ReturnType<typeof createFakeTown>;

export function createFakeTown(number = 77) {
  const mint = someone('mint'), payer = someone('payer'), driver = someone('Marisol'), rider = someone('Rosa');
  const rides = new Map<Address, ChainRide>();
  const steps = new Map<Address, Step[]>();
  const free = new Map<Address, number>();
  const answered = new Map<Base64, Sent>();
  const items: NewsItem[] = [];
  const waiters = new Set<() => void>();
  let changed: { key: Address; n: number }[] = [];
  const began = Date.now();
  let me = '', n = 0, ahead = 0;
  const time = () => 1_800_000_000 + Math.floor((Date.now() - began) / 1000) + ahead;
  const clock = (): Clock => ({ now: 1_800_000_000_000 + (Date.now() - began) + ahead * 1000, rate: 1, until: null, speed: 1 });
  const wake = () => { for (const w of [...waiters]) w(); };

  function say(ride: Address, told: Told): void {
    n += 1;
    items.push({ ...told, ride, n, at: time() * 1000 } as NewsItem);
    wake();
  }
  function announce(id: Address, from: ChainState, by: Address, settled?: { how: (typeof HOW)[number]; riderCents: number; driverCents: number }, told: Base64[] = []): void {
    const ride = rides.get(id)!;
    const event = (name: string, ...parts: Uint8Array[]) => eventData(name, id, ...parts);
    const events = [event('RideMoved', Uint8Array.of(CHAIN_STATES.indexOf(from), CHAIN_STATES.indexOf(ride.state)), addressBytes(by), i64(time())), ...told];
    if (settled) events.push(event('RideSettled', Uint8Array.of(HOW.indexOf(settled.how)), u64(toUnits(settled.riderCents)), u64(toUnits(settled.driverCents))));
    steps.set(id, [...(steps.get(id) ?? []), { at: time() * 1000, signature: `step-${n}`, events }]);
    n += 1;
    changed = [...changed.filter((c) => c.key !== id), { key: id, n }];
    wake();
  }
  function move(id: Address, to: ChainState, by: Address, more: Partial<ChainRide> = {}, ...told: Base64[]): void {
    const ride = rides.get(id)!;
    const from = ride.state;
    Object.assign(ride, { state: to }, more);
    announce(id, from, by, undefined, told);
  }
  function settle(id: Address, to: 'settled' | 'cancelled', how: (typeof HOW)[number], by: Address): void {
    const ride = rides.get(id)!;
    const from = ride.state;
    const back = to === 'cancelled' ? ride.fareCents : 0;
    Object.assign(ride, { state: to, settledAt: time() });
    free.set(ride.rider, (free.get(ride.rider) ?? 0) + back);
    free.set(ride.driver, (free.get(ride.driver) ?? 0) + ride.fareCents - back);
    announce(id, from, by, { how, riderCents: back, driverCents: ride.fareCents - back });
  }
  function book(who: Address, r: { rideId: Uint8Array; driver: Address; fareCents: number; termsHash: Uint8Array }): Address {
    const id = rideAddress(who, r.rideId);
    rides.set(id, {
      ...r, rider: who, payer, mint, state: 'booked', bookedAt: time(), acceptedAt: null, arrivedAt: null, startedAt: null, endedAt: null, endedByTimeout: false,
      disputedAt: null, settledAt: null, riderOfferCents: null, driverOfferCents: null, highestDriverOfferCents: null, riderDueCents: 0, driverDueCents: 0,
    });
    free.set(who, (free.get(who) ?? 0) - r.fareCents);
    announce(id, 'booked', who);
    return id;
  }

  function send({ message, signature }: Calls['send']['ask']): Sent {
    const known = answered.get(signature);
    if (known) return known;
    const bytes = fromBase64(message);
    if (!ed.verify(fromBase64(signature), bytes, addressBytes(me))) throw new Error('A signature that is not right');
    const { call, ride, args } = readMessage(bytes);
    const answer = ((): Sent => {
      if (call === 'book_ride') {
        const rideId = args.take(32), to = args.address(), fareCents = toCents(args.u64());
        if (rides.has(ride)) return { sent: 'refused', program: RIDES, error: 6000 };
        book(me, { rideId, driver: to, fareCents, termsHash: args.take(32) });
        return { sent: 'done' };
      }
      const before = rides.get(ride)!.state;
      const allowed: Partial<Record<string, ChainState[]>> = { accept_ride: ['booked'], cancel_ride: ['booked', 'on_the_way', 'arrived'], mark_arrived: ['on_the_way'], start_trip: ['arrived'], end_trip: ['in_trip'], confirm: ['ended'], open_dispute: ['ended'], make_offer: ['agreeing'], concede: ['agreeing'] };
      if (!allowed[call]?.includes(before)) return { sent: 'refused', program: RIDES, error: 6002 };
      if (call === 'accept_ride') move(ride, 'on_the_way', me, { acceptedAt: time() });
      if (call === 'mark_arrived') move(ride, 'arrived', me, { arrivedAt: time() });
      if (call === 'start_trip') move(ride, 'in_trip', me, { startedAt: time() });
      if (call === 'end_trip') move(ride, 'ended', me, { endedAt: time() });
      if (call === 'open_dispute') move(ride, 'agreeing', me, { disputedAt: time() }, eventData('DisputeOpened', ride, addressBytes(me), args.take(8)));
      if (call === 'make_offer') {
        const cents = toCents(args.u64());
        move(ride, 'agreeing', me, { riderOfferCents: cents }, eventData('OfferMade', ride, addressBytes(me), u64(toUnits(cents))));
      }
      if (call === 'concede') settle(ride, 'settled', 'concession', me);
      if (call === 'confirm') settle(ride, 'settled', 'rider', me);
      if (call === 'cancel_ride') settle(ride, 'cancelled', 'cancel', me);
      return { sent: 'done' };
    })();
    answered.set(signature, answer);
    return answer;
  }

  const truth: { [C in Call]: (ask: Calls[C]['ask']) => Calls[C]['answer'] | Promise<Calls[C]['answer']> } = {
    hello: () => ({ protocol: 1, rides: RIDES, jury: JURY }),
    join: (ask) => {
      me = ask.me;
      if (!free.has(me)) free.set(me, 100_00);
      return { number, genesis: genesisOf(number), mint, payer, screenOffset: 0, neighborsCanDecide: false, clock: clock() };
    },
    accounts: ({ keys }) => ({
      clock: clock(),
      accounts: keys.map((key) => {
        const ride = rides.get(key);
        if (ride) return { owner: RIDES, data: toBase64(rideData(ride)) };
        const money = (owner: Address, cents: number) => ({ owner: TOKEN, data: toBase64(dollarsData(mint, owner, cents)) });
        for (const [owner, cents] of free) if (dollarsAddress(mint, owner) === key) return money(owner, cents);
        for (const [id, r] of rides) if (dollarsAddress(mint, id) === key) return r.settledAt === null ? money(id, r.fareCents) : null;
        return null;
      }),
    }),
    history: ({ ride }) => steps.get(ride) ?? [],
    blockhash: () => ({ blockhash: addressOf(sha256(utf8(`block ${time()} ${n}`))) }),
    send,
    findDriver: () => {
      const known: TownDriver = { ...person(driver, 'Marisol'), car: { colorName: { en: 'Blue', es: 'azul' }, colorHex: '#2F5F9E', make: 'Toyota', model: 'Camry', plate: 'DEMO 21', wheelchairReady: false } };
      return { driver, person: known, approach: { points: [[-115.2, 36.16], [-115.2, 36.15]], meters: 1500, seconds: 300, source: 'estimate' }, pickupMinutes: 7 };
    },
    online: () => null, decline: () => null, addDollars: ({ cents }) => { free.set(me, free.get(me)! + cents); return null; }, practice: () => null, skip: () => ({ skipped: 'done' }), findCase: () => ({ draws: 0, ride: null, nextAt: null, why: 'offline' as const }), leave: () => null,
    tell: ({ ride, tell }) => {
      if (tell.what === 'digits' && rides.get(ride)?.driver === driver) say(ride, { what: 'digits', digits: tell.digits });
      return null;
    },
    async news({ after, wait }) {
      if (wait && n <= after) {
        await new Promise<void>((done) => {
          const end = () => { clearTimeout(limit); waiters.delete(end); done(); };
          const limit = setTimeout(end, 500);
          waiters.add(end);
        });
      }
      return { n, clock: clock(), changed: changed.filter((c) => c.n > after).map((c) => c.key), items: items.filter((i) => i.n > after) };
    },
  };

  const asked: { call: Call; ask: unknown }[] = [];
  const town = {
    number, mint, payer, driver, rider, rides, items, asked, say, move, settle, book,
    /** Changes true answers on their way to the app. */
    lie: ((_call, _ask, answer) => answer) as Lie,
    /** 'question': the town never hears of it. 'answer': the town hears and does it, and the app is not told. */
    lose: (() => null) as (call: Call) => 'question' | 'answer' | null,
    error: null as ErrorCode | null,
    pass(seconds: number) { ahead += seconds; n += 1; wake(); },
    sent: () => asked.filter((a) => a.call === 'send').map((a) => a.ask as Calls['send']['ask']),
    /** Somebody asks the person at the app to drive. */
    request(change: (terms: Terms) => Partial<{ fareCents: number; driver: Address; termsHash: Uint8Array }> = () => ({}), say: Partial<Terms> = {}): { ride: Address; told: Extract<Told, { what: 'request' }>['request'] } {
      const rideId = sha256(utf8(`ride ${n}`)), salt = sha256(utf8(`salt ${n}`));
      const [pickup, dropoff] = [PLACE('home'), PLACE('umc')];
      const needs: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };
      const [meters, seconds] = [4747, 364];
      const terms: Terms = { fareCents: quoteFare({ id: '', meters, seconds }).totalCents, driver: me, rider, pickup, dropoff, meters, seconds, needs, pickupMinutes: 7, ...say };
      const ride = book(rider, { rideId, driver: me, fareCents: terms.fareCents, termsHash: termsHash(salt, terms), ...change(terms) });
      const way = { points: [pickup.at, dropoff.at], meters, seconds, source: 'estimate' as const };
      return { ride, told: { ride, rideId: toBase64(rideId), rider: person(rider, 'Rosa'), terms, salt: toBase64(salt), route: way, approach: { ...way, meters: 1500, seconds: 300 } } };
    },
  };

  /** What `fetch` would be. */
  const fetch: Fetch = async (_url, { body }) => {
    const { call, ask } = JSON.parse(body) as { call: Call; ask: never };
    asked.push({ call, ask });
    const lost = town.lose(call);
    if (lost === 'question') throw new TypeError('Failed to fetch');
    const error = town.error ?? ('town' in (ask as object) && (ask as { town: number }).town !== number ? 'no_town' : null);
    const answer = error ? null : await truth[call](ask);
    if (lost === 'answer') throw new TypeError('Failed to fetch');
    const reply = error ? { error: { code: error } } : { ok: town.lie(call, ask, answer as never) };
    return { json: async () => JSON.parse(JSON.stringify(reply)) as unknown };
  };
  return Object.assign(town, { fetch });
}
