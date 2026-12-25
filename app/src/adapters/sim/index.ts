import type { Role } from '@blockassist/core';
import type { Locator, Places, Router, Services } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { createStandInWallets, testKeyOf } from '../wallet/standIn';
import { createAccount, createPractice, createReviewDesk } from './desks';
import { STORAGE_KEY, openEngine } from './engine';
import { forgetAway } from './forget';
import { createMoney } from './money';
import { createNotes } from './notes';
import { createDriverDesk, createNetwork } from './network';
import { createSignIn } from './signIn';
import type { Script } from './sim';
import { readWorld } from './readWorld';
import { cleanSaved, readSaved, type KeyValueStorage, type WatchStorage } from './storage';
import { createRoads } from './trips';
import { createChance } from './chance';

export { SavedDataUnreadable, isPersonal, type KeyValueStorage, type WatchStorage } from './storage';
export type { Script } from './sim';

export interface SimOptions {
  storage: KeyValueStorage;
  random: () => number; // 0 up to, not including, 1
  randomBytes: (length: number) => Uint8Array; // the platform's secure source, for keys and codes
  realNow: () => number;
  places: Places;
  router: Router;
  locator: Locator;
  language?: () => Lang; // for what the simulated people say
  watch?: WatchStorage; // where a second copy of the app can be open
  startClean?: boolean; // erase what is saved, without reading it first
  forget?: () => void; // after starting over, here or in another tab: drop what only this tab keeps
  script?: Script; // tests only
}

export type SimServices = Services & {
  stop(): void; // no more timers and no more saving
  saved(): Promise<void>; // everything so far is in storage
};

/** Erases riders from what practice mode has saved, while the app is in the other mode. */
export const cleanPractice = (storage: KeyValueStorage, realNow: number): Promise<void> => cleanSaved(storage, STORAGE_KEY, (text) => {
  const known = readWorld(text, realNow, false);
  if (!known) return null;
  const { world } = known;
  forgetAway(world, realNow, false);
  for (const part of [...world.accounts.map((a) => a.part), world.unclaimed]) if (part) forgetAway(part, realNow, true);
  return known;
});

/**
 * Practice mode: the whole ride network, played on this phone. Signing in proves nothing about who somebody is. No real cars, people or money.
 * Rejects with SavedDataUnreadable if something may be saved that cannot be read; it is then left untouched.
 */
export async function createSimServices(options: SimOptions): Promise<SimServices> {
  const { storage, random, randomBytes, realNow, places, router, locator, language = () => 'en', watch, startClean = false, forget, script = {} } = options;
  const roads = createRoads(places, router, createChance(random));
  const engine = await openEngine({ storage, random, realNow, language, places, roads, script, watch, startClean, forget });
  const network = createNetwork(engine, roads);
  const practice = () => network.capabilities().practice;
  const wallets = createStandInWallets({
    // A new account cannot have a key yet, so it does not matter if this phone can read anything.
    read: async (key) => (engine.sim.world().accounts.some((a) => testKeyOf(a.id) === key) ? readSaved(storage, key) : null),
    write: (key, value) => storage.setItem(key, value), randomBytes, practice,
  });
  return {
    network,
    driver: createDriverDesk(engine),
    review: createReviewDesk(engine),
    account: createAccount(engine),
    signIn: createSignIn({ engine, wallets, realNow, randomBytes, forgetKey: (key) => storage.removeItem(key) }),
    money: createMoney(engine, practice),
    notes: createNotes({
      notes: () => engine.sim.world().notes, change: engine.change, now: engine.now, newId: () => `note-${engine.sim.chance.code()}`, subscribe: engine.subscribe,
      ride: (id) => {
        const entry = engine.sim.world().entries.find((e) => !e.file && e.ride.id === id);
        return entry ? { ride: entry.ride, side: entry.side as Role } : null;
      },
    }),
    practice: createPractice(engine),
    places, router, locator,
    stop: engine.stop,
    saved: engine.saved,
  };
}
