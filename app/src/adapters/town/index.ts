import type { Services } from '../../ports';
import type { Instead } from '../../i18n';
import { connected } from '../../i18n/connected';
import type { Lang } from '../../i18n/dictionary';
import type { SimOptions } from '../sim';
import { createChance } from '../sim/chance';
import { readSaved } from '../sim/storage';
import { createRoads } from '../sim/trips';
import { createStandInWallets, damagedKeyOf, testKeyOf } from '../wallet/standIn';
import { createBallots, type Alone } from './ballots';
import { createDriverDesk } from './driver';
import { TOWN_KEY, openTownEngine, type Trouble } from './engine';
import { checkHello } from './genuine';
import type { Link } from './link';
import { createNeighbor } from './neighbor';
import { createNetwork } from './network';
import { createAccount, createMoney, createPractice, createSignIn } from './people';

export { createLink, isThisComputer } from './link';
export type { Trouble } from './engine';

export interface TownOptions extends Pick<SimOptions, 'storage' | 'random' | 'randomBytes' | 'realNow' | 'places' | 'router' | 'locator' | 'watch' | 'forget'> {
  link: Link;
  startClean?: boolean; // after the person said that what is saved may be erased
  language?: () => Lang;
  pause?: (ms: number) => Promise<void>;
  alone?: Alone; // without it two tabs may do the same at once, which costs an error message at most
}

/** What the app has to say about the town itself. */
export interface TownState {
  trouble(): Trouble | null;
  /** After the town was started again: forget its rides and dollars, stay the same person, and join the new one. */
  startAgain(): void;
  words: Instead; // for sentences that are true in plain practice only
}

export type TownServices = Services & { town: TownState; stop(): void; saved(): Promise<void> };

const KEYS = 'blockassist-town.';

async function eraseTown(storage: TownOptions['storage']): Promise<void> {
  const keys = await storage.getAllKeys();
  await Promise.all(keys.filter((k) => k.startsWith(TOWN_KEY) || k.startsWith(KEYS + testKeyOf(''))).map((k) => storage.removeItem(k)));
}

/** The app on the real programs, run by a small service on this computer. Test keys and test dollars only. */
export async function createTownServices(options: TownOptions): Promise<TownServices> {
  const { storage, link, random, randomBytes, realNow, places, router, locator, language = () => 'en', watch, forget } = options;
  const pause = options.pause ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const wallets = createStandInWallets({
    read: (key) => readSaved(storage, KEYS + key), write: (key, value) => storage.setItem(KEYS + key, value), randomBytes, practice: () => true,
  });
  const forgetKeys = async (accounts: readonly string[]): Promise<void> => {
    await Promise.all(accounts.flatMap((id) => [testKeyOf(id), damagedKeyOf(id)]).map((key) => storage.removeItem(KEYS + key).catch(() => {})));
  };
  if (options.startClean) await eraseTown(storage);
  const ballots = createBallots(storage, `${TOWN_KEY}.vote.`, pause);
  const engine = await openTownEngine({ storage, link, wallets, random, randomBytes, realNow, language, watch, forget, pause });
  const neighbor = createNeighbor(engine, link, ballots, options.alone ?? ((_name, work) => work()), randomBytes, language);
  engine.also(neighbor.work);
  return {
    network: createNetwork(engine, createRoads(places, router, createChance(random)), (town, pickup, needs, keep) => link.ask('findDriver', { town, pickup, needs, keep }), randomBytes),
    driver: createDriverDesk(engine, {
      online: (town, on, at) => link.ask('online', { town, on, at }), decline: (town, ride) => link.ask('decline', { town, ride }),
    }, language, pause),
    review: neighbor.review,
    account: createAccount(engine, language, async (accounts) => { await Promise.all([forgetKeys(accounts), ballots.dropAll()]); }),
    signIn: createSignIn(engine, wallets, realNow, randomBytes, async () => checkHello(await link.ask('hello', {})),
      async (me) => { await link.ask('join', { me }); }), // the first one founds the town, which takes a moment; what it says is checked when connecting
    money: createMoney(engine, link),
    practice: createPractice(engine, link, neighbor),
    places, router, locator,
    town: {
      trouble: engine.trouble,
      startAgain() {
        engine.startAgain();
        void ballots.dropAll(); // of panels that no longer exist
      },
      words: connected,
    },
    stop: engine.stop,
    saved: engine.saved,
  };
}
