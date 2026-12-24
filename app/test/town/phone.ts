import { afterEach } from 'vitest';
import type { Ride, RideState, Role } from '@blockassist/core';
import type { Town } from '../../../town/protocol';
import { createRouter } from '../../src/adapters/geo/router';
import type { KeyValueStorage, WatchStorage } from '../../src/adapters/sim';
import { createTownServices, type TownServices } from '../../src/adapters/town';
import type { Alone } from '../../src/adapters/town/ballots';
import type { Link } from '../../src/adapters/town/link';
import { ANA, NEEDS, PLACE, memoryStorage, offlinePlaces, signIn } from '../sim/helpers';

export interface Phone { link: Link; storage?: KeyValueStorage; watch?: WatchStorage; language?: () => 'en' | 'es'; realNow?: () => number; alone?: Alone; pause?: (ms: number) => Promise<void> }

const noNetwork = { getJson: () => Promise.reject(new Error('no network in tests')), remote: false };
const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

const towns = new Set<number>();
/** Every town runs a program of its own, so a test gives back what it has founded. A town that was not started for tests keeps them. */
afterEach(async () => {
  const url = process.env.TOWN_URL;
  const mine = [...towns];
  towns.clear();
  if (url) await Promise.all(mine.map((town) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ call: 'leave', ask: { town } }) }).catch(() => {})));
});
const remembered = ({ ask }: Link): Link => ({
  async ask(call, question, options) {
    const answer = await ask(call, question, options);
    if (call === 'join') towns.add((answer as Town).number);
    return answer;
  },
});

/** The app on a real clock, with secure randomness, as it runs in a browser. */
export function openPhone({ link, storage = memoryStorage(), watch, language, realNow = Date.now, alone, pause = (ms) => wait(Math.min(ms, 20)) }: Phone): Promise<TownServices> {
  return createTownServices({
    link: remembered(link), storage, watch, language, alone, random: Math.random, randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)), realNow,
    places: offlinePlaces(), router: createRouter(noNetwork), locator: { current: async () => ({ status: 'unavailable' }) },
    pause,
  });
}

export async function until<T>(done: () => T, most = 15_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + most; Date.now() < end; await wait(5)) {
    const found = done();
    if (found) return found as NonNullable<T>;
  }
  throw new Error('It never happened');
}

export async function begun(phone: Phone, mode: Role = 'rider'): Promise<TownServices> {
  const s = await openPhone(phone);
  await signIn(s, ANA);
  await s.account.update({ firstName: 'Ana', onboarded: true, mode });
  await until(() => s.money.free() > 0);
  return s;
}

export const TRIP = { pickup: PLACE('home'), dropoff: PLACE('umc') };

export async function book(s: TownServices): Promise<Ride> {
  const { quote, pickupMinutes } = await s.network.quote(TRIP.pickup, TRIP.dropoff, NEEDS);
  return s.network.book({ ...TRIP, needs: NEEDS, quoteId: quote.id, pickupMinutes });
}

/** Lets the town's clock run on until this ride is there. */
export async function reach(s: TownServices, id: string, state: RideState): Promise<Ride> {
  let last = 0;
  return until(() => {
    const ride = s.network.ride(id);
    if (ride?.state === state) return ride;
    if (Date.now() - last > 100 && !(ride?.state === 'arrived' && state === 'in_trip')) { // there the phones do the rest by themselves
      last = Date.now();
      s.practice!.skipToNextDeadline(id);
    }
    return null;
  });
}

/** Taps "Skip ahead" until something is so. A tap counts for nothing while the skip before it is still under way. */
export async function skipUntil(s: TownServices, id: string, done: () => boolean): Promise<void> {
  let last = 0;
  await until(() => {
    if (done()) return true;
    if (Date.now() - last > 250) {
      last = Date.now();
      s.practice!.skipToNextDeadline(id);
    }
    return false;
  });
}
