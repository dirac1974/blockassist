import type { Locator, Places, Router, Services } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { createAccount, createPractice, createReviewDesk } from './desks';
import { openEngine } from './engine';
import { createDriverDesk, createNetwork } from './network';
import type { Script } from './sim';
import type { KeyValueStorage, WatchStorage } from './storage';
import { createRoads } from './trips';
import { createChance } from './chance';

export type { KeyValueStorage, WatchStorage } from './storage';
export type { Script } from './sim';

export interface SimOptions {
  storage: KeyValueStorage;
  random: () => number; // 0 up to, not including, 1
  realNow: () => number;
  places: Places;
  router: Router;
  locator: Locator;
  language?: () => Lang; // for what the simulated people say
  watch?: WatchStorage; // where a second copy of the app can be open
  script?: Script; // tests only
}

export type SimServices = Services & {
  stop(): void; // no more timers and no more saving
  saved(): Promise<void>; // everything so far is in storage
};

/** Practice mode: the whole ride network, played on this phone. No real cars, people or money. */
export async function createSimServices(options: SimOptions): Promise<SimServices> {
  const { storage, random, realNow, places, router, locator, language = () => 'en', watch, script = {} } = options;
  const roads = createRoads(places, router, createChance(random));
  const engine = await openEngine({ storage, random, realNow, language, places, roads, script, watch });
  return {
    network: createNetwork(engine, roads),
    driver: createDriverDesk(engine),
    review: createReviewDesk(engine),
    account: createAccount(engine),
    practice: createPractice(engine),
    places, router, locator,
    stop: engine.stop,
    saved: engine.saved,
  };
}
