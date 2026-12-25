import { Buffer } from 'node:buffer';
import { quoteFare, type Needs, type Place } from '@blockassist/core';
import { FAMILIAR_PLACES } from '../../app/src/adapters/geo/places.data';
import { createRouter } from '../../app/src/adapters/geo/router';
import { decodeDollars, decodeRide } from '../../app/src/adapters/town/chain/accounts';
import { decodeNews } from '../../app/src/adapters/town/chain/events';
import { messageBytes, type Instruction } from '../../app/src/adapters/town/chain/message';
import { dollarsAddress, rideAddress } from '../../app/src/adapters/town/chain/programs';
import { bookRide, rideCall, type RideCall } from '../../app/src/adapters/town/chain/rides';
import { termsHash } from '../../app/src/adapters/town/terms';
import type { NewsItem, Request, Sent, Tell, Town as Info, Trip } from '../protocol';
import { openChain } from '../src/chain';
import { readPrograms } from '../src/programs';
import { ids, Keypair, PublicKey, sdk, signBytes } from '../src/solana';
import { openTown, SCREEN_OFFSET, type Town, type TownInput } from '../src/town';
import { recorded } from './beacons';

/** The town opens at the same moment every time: which beacons it needs follows from its clock. */
export const OPENS = Date.UTC(2026, 9, 21, 12) / 1000;
/** The real time then. */
export const START = OPENS * 1000 + SCREEN_OFFSET;

const NO_NEEDS: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };
const router = createRouter({ getJson: () => Promise.reject(new Error('offline')), remote: false });
export const [HERE, THERE] = [FAMILIAR_PLACES[0]!, FAMILIAR_PLACES[5]!] as [Place, Place];
const programs = readPrograms();

/** The same dice every time. */
export function dice(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

export interface Phone {
  town: Town;
  info: Info;
  me: string;
  key: Keypair;
  pass(seconds: number): Promise<void>; // real time, as far as the town can tell
  until(hours: number): Promise<void>; // since the town opened, so that the beacons are known beforehand
  now(): Promise<number>; // seconds of town time
  said<W extends NewsItem['what']>(what: W): Promise<Extract<NewsItem, { what: W }>[]>;
  address(ride: string, round?: number): Promise<{ key: string }>;
  panel(ride: string, round?: number): Promise<ReturnType<typeof sdk.decodePanel> | null>;
  ride(id: string): Promise<ReturnType<typeof decodeRide>>;
  cents(owner: string): Promise<number>;
  sign(instructions: Instruction[], signer?: Keypair): Promise<{ message: string; signature: string }>;
  act(id: string, call: RideCall): Promise<Sent>;
  tell(ride: string, tell: Tell): Promise<null>;
  prepare(needs?: Needs, driver?: string): Promise<{ trip: Trip; booking: Instruction }>;
  book(needs?: Needs): Promise<string>;
  takeRide(until?: 'in_trip' | 'ended'): Promise<string>;
  settledBy(id: string): Promise<string[]>;
  close(): void;
}

/** A phone as the app's side would be: its own key, its own encoding of messages, and accounts it reads itself. */
export async function openPhone(script: TownInput['script'] = {}, seed = 7, realClock = false, more: Partial<TownInput> = {}): Promise<Phone> {
  const keys = dice(seed + 1_000_000);
  const newKey = (): Keypair => Keypair.fromSeed(Uint8Array.from({ length: 32 }, () => Math.floor(keys() * 256)));
  const key = newKey();
  const me = key.publicKey.toBase58();
  const start = realClock ? Date.now() : START;
  let skipped = 0;
  const town = await openTown({ chain: openChain(), programs, me, number: 42, random: dice(seed), script, newKey, beacons: recorded, realNow: realClock ? Date.now : () => start + skipped, ...more });
  const info = await town.info();
  let told = 0;

  const phone: Phone = {
    town, info, me, key,
    async pass(seconds) {
      // In small steps, as the timers would do it: requests are looked for beside the clock.
      for (let left = seconds; left > 0; left -= 1) {
        skipped += Math.min(1, left) * 1000;
        await town.blockhash();
        await new Promise((r) => setTimeout(r, 0));
      }
    },
    now: async () => (await town.info()).clock.now / 1000,
    async until(hours) {
      const missing = async (): Promise<number> => OPENS + hours * 3600 - (await phone.now());
      if (await missing() < 0) throw new Error('that moment has passed');
      for (let left = await missing(); left > 0; left = await missing()) { // the town stops where the phone has something to do
        skipped += left * 1000;
        await town.blockhash();
      }
    },
    said: async (what) => (await town.news({ after: 0, wait: false })).items.filter((i) => i.what === what) as never,
    async address(ride, round = 0) {
      const disputedAt = BigInt((await phone.ride(ride)).disputedAt!);
      return { key: sdk.panelPda(ids, { ride: new PublicKey(ride), disputedAt, round }).toBase58() };
    },
    async panel(ride, round = 0) {
      const { key } = await phone.address(ride, round);
      const { accounts: [account] } = await town.accounts({ keys: [key] });
      return account ? sdk.decodePanel(Buffer.from(account.data, 'base64')) : null;
    },
    async ride(id) {
      const { accounts: [account] } = await town.accounts({ keys: [id] });
      return decodeRide({ owner: account!.owner, data: Buffer.from(account!.data, 'base64') });
    },
    async cents(owner) {
      const { accounts: [account] } = await town.accounts({ keys: [dollarsAddress(info.mint, owner)] });
      return account ? decodeDollars({ owner: account.owner, data: Buffer.from(account.data, 'base64') }, info.mint, owner) : 0;
    },
    async sign(instructions, signer = key) {
      const { blockhash } = await town.blockhash();
      const bytes = messageBytes(info.payer, blockhash, instructions);
      return { message: Buffer.from(bytes).toString('base64'), signature: signBytes(signer, bytes).toString('base64') };
    },
    act: async (id, call) => town.send(await phone.sign([rideCall(me, id, call)])),
    tell: (ride, tell) => town.tell({ id: `t${(told += 1)}`, ride, tell }),
    async prepare(needs = NO_NEEDS) {
      const found = (await town.findDriver({ pickup: HERE, needs, keep: null }))!;
      const route = await router.route(HERE.at, THERE.at);
      const rideId = newKey().publicKey.toBytes();
      const salt = newKey().publicKey.toBytes();
      const { totalCents: fareCents } = quoteFare({ id: 'q', meters: route.meters, seconds: route.seconds });
      const terms = { fareCents, driver: found.driver, rider: me, pickup: HERE, dropoff: THERE, meters: route.meters, seconds: route.seconds, needs, pickupMinutes: found.pickupMinutes };
      const trip: Trip = { ride: rideAddress(me, rideId), terms, salt: Buffer.from(salt).toString('base64'), route, approach: found.approach };
      return { trip, booking: bookRide({ payer: info.payer, rider: me, driver: found.driver, mint: info.mint, rideId, fareCents, termsHash: termsHash(salt, terms) }) };
    },
    async book(needs) {
      const { trip, booking } = await phone.prepare(needs);
      await phone.tell(trip.ride, { what: 'trip', trip });
      const sent = await town.send(await phone.sign([booking]));
      if (sent.sent !== 'done') throw new Error(JSON.stringify(sent));
      return trip.ride;
    },
    /** Books and rides, as the rider: until the car drives, or to the end. */
    async takeRide(until = 'ended') {
      const id = await phone.book();
      await phone.pass(8);
      while ((await phone.ride(id)).state === 'on_the_way') await town.skip({ ride: id });
      await phone.tell(id, { what: 'digits', digits: '4071' });
      await phone.pass(13);
      const typed = (await phone.said('digits')).at(-1);
      if (typed?.what !== 'digits' || typed.digits !== '4071') throw new Error('the driver typed something else');
      await phone.act(id, { call: 'start_trip' });
      if (until === 'in_trip') return id;
      while ((await phone.ride(id)).state === 'in_trip') await town.skip({ ride: id });
      return id;
    },
    async settledBy(id) {
      const events = (await town.history({ ride: id })).flatMap((s) => s.events).map((e) => decodeNews(Buffer.from(e, 'base64')));
      return events.flatMap((e) => (e?.news === 'settled' ? [`${e.by} ${e.riderCents} ${e.driverCents}`] : []));
    },
    close: () => town.stop(),
  };
  return phone;
}

export async function request(phone: Phone): Promise<Request> {
  await phone.town.online({ on: true, at: HERE.at });
  for (let i = 0; i < 40; i++) {
    const last = (await phone.said('request')).at(-1);
    if (last?.what === 'request') return last.request;
    await phone.pass(1);
  }
  throw new Error('nobody asked');
}
