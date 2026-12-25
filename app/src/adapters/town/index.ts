import type { Services } from '../../ports';
import type { Instead } from '../../i18n';
import { connected } from '../../i18n/connected';
import type { Lang } from '../../i18n/dictionary';
import type { SimOptions } from '../sim';
import { createChance } from '../sim/chance';
import { backupKey, cleanSaved, readSaved } from '../sim/storage';
import { createNotes } from '../sim/notes';
import { createRoads } from '../sim/trips';
import { createStandInWallets, damagedKeyOf, testKeyOf } from '../wallet/standIn';
import { createBallots, type Alone } from './ballots';
import { createDriverDesk } from './driver';
import { TOWN_KEY, openTownEngine, type Trouble } from './engine';
import { forgetRiders } from './forget';
import { checkHello } from './genuine';
import { TO_FOUND_A_TOWN, type Link } from './link';
import { createNeighbor } from './neighbor';
import { createNetwork } from './network';
import { readWorld } from './readWorld';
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
  /** From then until a town has answered. */
  startingAgain(): boolean;
  words: Instead; // for sentences that are true in plain practice only
}

export type TownServices = Services & { town: TownState; stop(): void; saved(): Promise<void> };

const KEYS = 'blockassist-town.';

/** By their names, so that also keys and damaged copies go of which no account knows any more. */
async function eraseTown(storage: TownOptions['storage'], accounts: readonly string[] = []): Promise<void> {
  const keys = await storage.getAllKeys().catch(() => []);
  const known = accounts.flatMap((id) => [testKeyOf(id), damagedKeyOf(id)]).map((key) => KEYS + key);
  const ours = keys.filter((k) => k.startsWith(TOWN_KEY) || k.startsWith(KEYS + testKeyOf('')));
  await Promise.all([...new Set([...ours, ...known, TOWN_KEY, backupKey(TOWN_KEY)])].map((k) => storage.removeItem(k).catch(() => {})));
}

/** Erases riders from what was saved with the test program, while the app is in practice mode and asks no town. */
export const cleanTown = (storage: TownOptions['storage'], realNow: number): Promise<void> => cleanSaved(storage, TOWN_KEY, (text) => {
  const known = readWorld(text, realNow);
  if (known) forgetRiders(known.world, { time: known.world.time, wall: realNow, lost: true });
  return known;
});

/** The app on the real programs, run by a small service on this computer. Test keys and test dollars only. */
export async function createTownServices(options: TownOptions): Promise<TownServices> {
  const { storage, link, random, randomBytes, realNow, places, router, locator, language = () => 'en', watch, forget } = options;
  const pause = options.pause ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const wallets = createStandInWallets({
    read: (key) => readSaved(storage, KEYS + key), write: (key, value) => storage.setItem(KEYS + key, value), randomBytes, practice: () => true,
  });
  if (options.startClean) await eraseTown(storage);
  const ballots = createBallots(storage, `${TOWN_KEY}.vote.`, pause);
  const engine = await openTownEngine({ storage, link, wallets, random, randomBytes, realNow, language, watch, forget, pause, left: (cases, me) => ballots.forget(cases, me) });
  const neighbor = createNeighbor(engine, link, ballots, options.alone ?? ((_name, work) => work()), randomBytes, language);
  engine.also(neighbor.work);
  const network = createNetwork(engine, createRoads(places, router, createChance(random)), (town, pickup, needs, keep) => link.ask('findDriver', { town, pickup, needs, keep }), randomBytes);
  return {
    network,
    driver: createDriverDesk(engine, {
      online: (town, on, at) => link.ask('online', { town, on, at }), decline: (town, ride) => link.ask('decline', { town, ride }),
    }, language, pause),
    review: neighbor.review,
    account: createAccount(engine, language, (accounts) => eraseTown(storage, accounts)),
    signIn: createSignIn(engine, wallets, realNow, randomBytes, async () => checkHello(await link.ask('hello', {})),
      async (me) => { await link.ask('join', { me }, { patience: TO_FOUND_A_TOWN }); }), // the first one founds the town, which takes a moment; what it says is checked when connecting
    money: createMoney(engine, link),
    notes: createNotes({
      notes: () => engine.world().notes, change: engine.change, now: engine.now, newId: () => `note-${engine.chance.code()}`, subscribe: engine.subscribe,
      ride: (id) => { const ride = network.ride(id); return ride && { ride, side: engine.find(id)!.side }; },
    }),
    practice: createPractice(engine, link, neighbor),
    places, router, locator,
    town: { trouble: engine.trouble, startAgain: engine.startAgain, startingAgain: engine.startingAgain, words: connected },
    stop: engine.stop,
    saved: engine.saved,
  };
}
