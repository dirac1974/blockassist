import { afterEach, beforeEach, vi } from 'vitest';
import type { Needs, Panel, Place, Ride, RideState, Role } from '@blockassist/core';
import { createPlaces } from '../../src/adapters/geo/places';
import { createRouter } from '../../src/adapters/geo/router';
import { PRACTICE_HOME } from '../../src/adapters/geo/places.data';
import { createSimServices, type KeyValueStorage, type WatchStorage, type Script, type SimServices } from '../../src/adapters/sim';
import { STORAGE_KEY } from '../../src/adapters/sim/engine';
import type { World } from '../../src/adapters/sim/world';
import type { Contact, Router, Services } from '../../src/ports';

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const START = new Date('2026-12-23T10:00:00Z').getTime();

export function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
    removeItem: async (key) => { data.delete(key); },
    getAllKeys: async () => [...data.keys()],
  };
}

/** One storage seen by several tabs: each hears what the others save, a moment later, as in a browser. */
export function sharedStorage() {
  const memory = memoryStorage();
  const tabs: { key: string; changed: (text: string | null) => void }[] = [];
  const tab = (): { storage: KeyValueStorage; watch: WatchStorage } => {
    let mine: (typeof tabs)[number] | null = null;
    const tell = (key: string, text: string | null) => setTimeout(() => { for (const t of tabs) if (t !== mine && t.key === key) t.changed(text); }, 1);
    return {
      storage: {
        getItem: memory.getItem,
        getAllKeys: memory.getAllKeys,
        setItem: async (key, text) => { await memory.setItem(key, text); tell(key, text); },
        removeItem: async (key) => { await memory.removeItem(key); tell(key, null); },
      },
      watch(key, changed) {
        const t = (mine = { key, changed });
        tabs.push(t);
        return () => { if (tabs.includes(t)) tabs.splice(tabs.indexOf(t), 1); };
      },
    };
  };
  return { memory, tab };
}

/** mulberry32: small, and the same numbers on every computer. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededBytes(seed: number): (length: number) => Uint8Array {
  const random = seeded(seed + 1_000_000);
  return (length) => Uint8Array.from({ length }, () => Math.floor(random() * 256));
}

const noNetwork = { getJson: () => Promise.reject(new Error('no network in tests')), remote: false };
export const offlinePlaces = () => createPlaces(noNetwork);
export const PLACE = (id: string): Place => (id === 'home' ? PRACTICE_HOME : offlinePlaces().suggestions().find((p) => p.id === id)!);
export const NEEDS: Needs = { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false };

const running: SimServices[] = [];

export function useFakeTime(): void {
  beforeEach(() => { vi.useFakeTimers({ now: START }); });
  afterEach(() => {
    for (const s of running.splice(0)) s.stop();
    vi.useRealTimers();
  });
}

export interface Options { storage?: KeyValueStorage; seed?: number; script?: Script; language?: () => 'en' | 'es'; watch?: WatchStorage; startClean?: boolean; forget?: () => void; router?: Router }

export async function open({ storage = memoryStorage(), seed = 1, script, language, watch, startClean, forget, router = createRouter(noNetwork) }: Options = {}): Promise<SimServices> {
  const services = await createSimServices({
    storage, script, language, watch, startClean, forget, random: seeded(seed), randomBytes: seededBytes(seed), realNow: Date.now, places: offlinePlaces(), router,
    locator: { current: async () => ({ status: 'unavailable' }) },
  });
  running.push(services);
  return services;
}

export const ANA: Contact = { kind: 'phone', value: '(702) 555-0134' };
export const BEA: Contact = { kind: 'email', value: 'bea@example.com' };

export async function signIn(s: Services, contact: Contact = ANA): Promise<{ isNew: boolean }> {
  const { practiceCode } = await s.signIn.start(contact);
  return s.signIn.confirm(practiceCode!);
}

export async function onboarded(options: Options = {}, mode: Role = 'rider'): Promise<SimServices> {
  const s = await open(options);
  await signIn(s);
  await s.account.update({ firstName: 'Ana', onboarded: true, mode });
  return s;
}

export const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Real milliseconds until `done`, looking ten times a second. */
export async function until(done: () => unknown, most = 5 * MINUTE): Promise<number> {
  for (let gone = 0; gone <= most; gone += 100) {
    if (done()) return gone;
    await pass(100);
  }
  throw new Error('It never happened');
}

export async function book(s: SimServices, needs: Needs = NEEDS, to = 'umc'): Promise<Ride> {
  const trip = { pickup: PLACE('home'), dropoff: PLACE(to) };
  const { quote, pickupMinutes } = await s.network.quote(trip.pickup, trip.dropoff, needs);
  return s.network.book({ ...trip, needs, quoteId: quote.id, pickupMinutes });
}

export const stateOf = (s: SimServices, id: string): RideState | undefined => s.network.ride(id)?.state;
export const reach = (s: SimServices, id: string, state: RideState, most?: number) => until(() => stateOf(s, id) === state, most);

export async function rideTo(s: SimServices, state: RideState, needs?: Needs, to?: string): Promise<Ride> {
  const { id } = await book(s, needs, to);
  for (const next of ['on_the_way', 'arrived', 'in_trip', 'ended'] as const) {
    if (stateOf(s, id) === state) break;
    await reach(s, id, next);
  }
  if (stateOf(s, id) !== state) throw new Error(`Never got to ${state}`);
  return s.network.ride(id)!;
}

/** Goes online, takes the first offer and drives until `state`. */
export async function driveTo(s: SimServices, state: RideState): Promise<Ride> {
  if (!s.driver.online()) await s.driver.setOnline(true);
  await until(() => s.driver.currentOffer());
  const { id } = await s.driver.acceptOffer(s.driver.currentOffer()!.ride.id);
  const at = () => s.network.driverPosition(id)!;
  if (state === 'on_the_way') return s.network.ride(id)!;
  await until(() => at().etaSeconds === 0);
  await s.network.act(id, { type: 'driver_arrives', by: 'driver' });
  if (state === 'arrived') return s.network.ride(id)!;
  await until(() => s.practice!.riderSays(id));
  await s.driver.tryPin(id, s.practice!.riderSays(id)!);
  if (state === 'in_trip') return s.network.ride(id)!;
  let before = Infinity;
  while (at().etaSeconds < before) { // until it stands still, at the drop-off or short of it
    before = at().etaSeconds;
    await pass(3 * SECOND);
  }
  await s.network.act(id, { type: 'end', by: 'driver' });
  return s.network.ride(id)!;
}

export async function reload(s: SimServices, options: Options & { storage: KeyValueStorage }): Promise<SimServices> {
  await s.saved();
  s.stop();
  return open(options);
}

export const savedWorld = (storage: ReturnType<typeof memoryStorage>): World => JSON.parse(storage.data.get(STORAGE_KEY)!) as World;

/** Skips ahead until the panel of this ride is in `phase`. */
export function skipToPanel(s: SimServices, id: string, phase: Panel['phase'], round = 0): void {
  const there = () => { const panel = s.network.ride(id)?.problem?.panel; return panel?.phase === phase && panel.round === round; };
  for (let i = 0; i < 9 && !there(); i++) s.practice!.skipToNextDeadline(id);
  if (!there()) throw new Error(`The panel was never ${phase}`);
}
