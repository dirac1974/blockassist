import type { Ride } from '@blockassist/core';
import { quoteFare, step } from '@blockassist/core';
import type { Account, Base64, Clock, Drive, News, NewsItem, Request, Sent, Tell } from '../../../../town/protocol';
import { RideError, type Unsubscribe } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { createChance } from '../sim/chance';
import { createSaver, eraseDrafts, readSaved, setAside, type KeyValueStorage, type WatchStorage } from '../sim/storage';
import { STORAGE_KEY as PRACTICE_KEY } from '../sim/engine';
import { forgetOld, forgetsAt } from '../sim/codes';
import { isNewer } from '../sim/world';
import type { Wallet, WalletService } from '../wallet/types';
import { announcedIn, isOver } from './announced';
import { isDone, messageFor, refusal } from './calls';
import { NotGenuine, decodeDollars, decodeRide, type ChainRide, type RawAccount } from './chain/accounts';
import { fromBase64, toBase64, type Address } from './chain/bytes';
import { dollarsAddress } from './chain/programs';
import { checkClock, checkDrive, checkHello, checkRequest, checkRide, checkTown, isAddress } from './genuine';
import { linesOf } from './lines';
import { TownError, type Link } from './link';
import { readWorld } from './readWorld';
import { chainRide, driveNow, rideView } from './view';
import { NOTHING_ANNOUNCED, freshPart, freshWorld, merged, otherKey, type Entry, type Part, type SavedCall, type World } from './world';

/** Apart from everything of practice mode, which erases only what begins with "blockassist." */
export const TOWN_KEY = 'blockassist-town.world';

/** What is wrong with the town, if anything. 'restarted': it was started again and knows nothing of this person's rides. */
export type Trouble = 'gone' | 'restarted' | 'wrong';

export interface EngineInput {
  storage: KeyValueStorage;
  link: Link;
  wallets: WalletService;
  random: () => number;
  randomBytes: (length: number) => Uint8Array;
  realNow: () => number;
  language: () => Lang;
  watch?: WatchStorage;
  forget?: () => void; // drop what only this tab keeps
  pause?: (ms: number) => Promise<void>;
}

export type TownEngine = Awaited<ReturnType<typeof openTownEngine>>;

const AT_A_TIME = 9; // rides in one question: two accounts each, and this person's own, make at most 20
const TRIES = [300, 1000, 2500]; // milliseconds between looking again whether something has arrived
const TOO_OLD = 3 * 60_000; // a decision that has not arrived after this long is not sent again by itself
const LONG_POLL = 30_000;

export async function openTownEngine(input: EngineInput) {
  const { storage, link, wallets, realNow, language } = input;
  const pause = input.pause ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const chance = createChance(input.random);
  const listeners = new Set<() => void>();
  const tellAll = (): void => { for (const listener of [...listeners]) listener(); };
  const saver = createSaver(storage, TOWN_KEY, tellAll);
  const tab = chance.code();
  const saved = await readSaved(storage, TOWN_KEY);
  const known = readWorld(saved);
  if (saved && !known) await setAside(storage, TOWN_KEY, saved);
  let world: World = known ?? freshWorld({ revision: 0, by: tab, life: chance.code() });
  let trouble: Trouble | null = null;
  let stopped = false;
  let turn = 0; // changes whenever somebody else signs in; answers to earlier questions are then dropped
  let wallet: Wallet | null = null;
  let clock: { said: Clock; at: number } | null = null;
  let shown = 0;
  let listening: AbortController | null = null;
  let heldTimer: ReturnType<typeof setTimeout> | undefined;
  let codeTimer: ReturnType<typeof setTimeout> | undefined;
  let proved: Promise<void> = Promise.resolve(); // the first look at the town after opening the app or signing in, however it ended
  const busy = new Set<string>(); // rides with something under way in this tab

  // --- Time ---

  /** Chain time in milliseconds. It never goes on past what the town allows, nor while the town does not answer. */
  function chainNow(): number {
    if (!clock) return shown;
    const { said, at } = clock;
    const reach = said.now + Math.max(0, realNow() - at) * said.rate;
    shown = Math.max(shown, Math.min(reach, said.until ?? Infinity));
    return Math.floor(shown);
  }
  function setClock(said: Clock): void {
    checkClock(said);
    clock = { said, at: realNow() };
  }
  const offset = (): number => world.town?.screenOffset ?? 0;
  const now = (): number => (world.town ? chainNow() + offset() : realNow());

  // --- State ---

  function publish(): void {
    if (stopped) return;
    forgetCodes();
    if (world.town) world.time = chainNow();
    world.stamp = { ...world.stamp, revision: world.stamp.revision + 1, by: tab };
    saver.save(JSON.stringify(world));
    tellAll();
  }
  /** The full contact goes with a code that is too old, also if nobody looks. */
  function forgetCodes(): void {
    clearTimeout(codeTimer);
    forgetOld(world, realNow());
    const at = forgetsAt(world);
    if (at !== Infinity) codeTimer = setTimeout(publish, Math.max(0, at - realNow()) + 1);
  }
  function change<T>(work: () => T): T {
    try { return work(); } finally { publish(); }
  }
  function setTrouble(next: Trouble | null): void {
    if (trouble === next) return;
    trouble = next;
    if (next === 'gone' && clock) clock = { said: { ...clock.said, now: chainNow(), rate: 0 }, at: realNow() };
    tellAll();
  }
  const find = (id: string): Entry | undefined => world.entries.find((e) => e.id === id);
  const view = (entry: Entry): Ride | null => rideView(entry, { offset: offset(), lang: language() });
  const myAddress = (): Address => world.accounts.find((a) => a.id === world.signedIn)?.address ?? '';

  function adopt(text: string | null): void {
    const other = readWorld(text);
    if (stopped || !other) return;
    if (isNewer(world.stamp, other.stamp)) return saver.save(JSON.stringify(world));
    if (!isNewer(other.stamp, world.stamp)) return;
    const left = other.signedIn !== world.signedIn || other.stamp.life !== world.stamp.life;
    world = merged(other, world);
    tellAll();
    if (left) {
      input.forget?.();
      begin();
    }
  }

  // --- Reading the chain ---

  interface Read { entry: Entry; chain: ChainRide; bytes: Base64; heldCents: number }

  /** What is still of interest: everything but rides that are paid out and bookings that never arrived. */
  const live = (entry: Entry): boolean => (entry.account === null ? entry.intent !== null : entry.heldCents > 0);

  /**
   * Reads this person's money and rides, checks all of it, and only then takes it over. A ride can move on between two
   * answers; so what does not fit together is read again before anybody is accused of anything.
   */
  async function refresh(also: readonly string[] = []): Promise<void> {
    for (let round = 0; ; round += 1) {
      try {
        return await readAll(also);
      } catch (error) {
        if (!(error instanceof NotGenuine) || round >= 2) throw error;
        await pause(50);
      }
    }
  }

  async function readAll(also: readonly string[]): Promise<void> {
    const { town } = world;
    if (!town) return;
    const mine = turn;
    const me = myAddress();
    const dollars = dollarsAddress(town.mint, me);
    const entries = world.entries.filter((e) => live(e) || also.includes(e.id));
    for (let from = 0; from === 0 || from < entries.length; from += AT_A_TIME) {
      const some = entries.slice(from, from + AT_A_TIME);
      const keys = [dollars, ...some.flatMap((e) => [e.id, dollarsAddress(town.mint, e.id)])];
      const answer = await link.ask('accounts', { town: town.number, keys });
      if (answer.accounts?.length !== keys.length) throw new NotGenuine('Not one answer for each account');
      const accounts = answer.accounts.map(raw);
      const freeCents = accounts[0] ? decodeDollars(accounts[0], town.mint, me) : 0;
      const read = some.flatMap((entry, i) => readRide(entry, accounts[1 + 2 * i]!, accounts[2 + 2 * i]!, town.mint) ?? []);
      const announced = new Map<string, Entry['announced']>();
      for (const { entry, chain, bytes } of read) {
        const unexplained = (chain.disputedAt !== null || isOver(chain)) && (bytes !== entry.account || (isOver(chain) && !entry.announced.settled));
        if (unexplained) announced.set(entry.id, announcedIn(await link.ask('history', { town: town.number, ride: entry.id }), entry.id, chain));
      }
      if (stopped || mine !== turn) return;
      setClock(answer.clock);
      take(read, announced, freeCents, entries.length <= AT_A_TIME);
    }
  }

  function readRide(entry: Entry, ride: RawAccount | null, vault: RawAccount | null, mint: Address): Read | null {
    if (!ride) {
      if (entry.account !== null) throw new NotGenuine('A ride has disappeared');
      return null;
    }
    const chain = decodeRide(ride);
    checkRide(chain, { ride: entry.id, terms: entry.terms, salt: entry.salt }, mint);
    const heldCents = vault ? decodeDollars(vault, mint, entry.id) : 0;
    if (heldCents < (isOver(chain) ? chain.riderDueCents + chain.driverDueCents : chain.fareCents)) throw new NotGenuine('The fare is not there');
    const before = chainRide(entry);
    if (before && (before.bookedAt !== chain.bookedAt || (isOver(before) && before.state !== chain.state))) throw new NotGenuine('The past has changed');
    return { entry, chain, bytes: toBase64(ride.data), heldCents };
  }

  /** `whole`: the money and every ride were read at one moment, so that what cannot be explained by rides came from the town. */
  function take(read: readonly Read[], announced: ReadonlyMap<string, Entry['announced']>, freeCents: number, whole: boolean): void {
    let news = false;
    for (const { entry, chain, bytes, heldCents } of read) {
      const current = find(entry.id); // another tab may have replaced the object
      if (!current) continue;
      if (current.account !== bytes || current.heldCents !== heldCents) news = true;
      const said = announced.get(entry.id);
      Object.assign(current, { account: bytes, heldCents }, said ? { announced: said } : {});
      if (current.intent && isDone(chain, current.intent.call, current.side)) current.intent = null;
    }
    if (freeCents !== world.freeCents) news = true;
    world.freeCents = freeCents;
    const more = whole ? freeCents - linesOf(world).free : 0;
    if (more > 0) {
      world.added.push({ at: chainNow(), cents: more });
      news = true;
    }
    if (news) publish();
  }

  // --- Sending ---

  /** Errors of the town as the screens know them. Before anything is sent, silence means that nothing has happened. */
  async function before<T>(work: () => Promise<T>): Promise<T> {
    await proved;
    try {
      return await work();
    } catch (error) {
      if (error instanceof NotGenuine) {
        setTrouble('wrong');
        throw new RideError('not_genuine');
      }
      if (error instanceof TownError) throw new RideError(error.code === 'silent' || error.code === 'broken' ? 'no_answer' : error.code === 'no_town' ? 'town_restarted' : 'not_allowed_now');
      throw error;
    }
  }

  function townOf(): NonNullable<Part['town']> {
    if (!world.signedIn) throw new RideError('signed_out');
    if (trouble === 'wrong') throw new RideError('not_genuine');
    if (!world.town || !wallet) throw new RideError('no_answer');
    if (trouble === 'restarted') throw new RideError('town_restarted');
    return world.town;
  }

  const tell = (entry: Entry, id: string, what: Tell): Promise<null> =>
    link.ask('tell', { town: townOf().number, id: `${entry.id}/${id}`, ride: entry.id, tell: what });

  /**
   * One step of a ride: look at it as it is now, let `mayI` refuse, save the decision, sign and send. Resolves when the
   * account shows that it has happened. 'not_known_yet': it was sent and nobody answered; the app goes on looking.
   */
  async function carry(id: string, call: SavedCall, mayI: (ride: Ride) => void, tells: readonly { id: string; tell: Tell }[] = []): Promise<Entry> {
    if (busy.has(id)) throw new RideError('not_known_yet');
    busy.add(id);
    try {
      await proved;
      townOf();
      await before(() => refresh([id]));
      const entry = find(id);
      if (!entry) throw new RideError('not_found');
      if (entry.intent && call.call !== 'book_ride') throw new RideError('not_known_yet');
      const chain = chainRide(entry);
      const ride = view(entry);
      if (ride) mayI(ride);
      change(() => {
        entry.tells = [...tells];
        entry.intent = { call, stateBefore: chain?.state ?? 'none', message: null, signature: null, sentAt: realNow() };
      });
      return await deliver(id);
    } finally {
      busy.delete(id);
    }
  }

  /** From a saved decision to a step on the chain. Also used after a reload. */
  async function deliver(id: string): Promise<Entry> {
    const town = townOf();
    const mine = turn;
    const drop = (): void => change(() => {
      const entry = find(id);
      if (entry?.account === null) world.entries = world.entries.filter((e) => e !== entry);
      else if (entry) entry.intent = null;
    });
    let sent = !!find(id)?.intent?.message; // from then on silence no longer means that nothing has happened
    for (let round = 0; ; round += 1) {
      const entry = find(id);
      if (mine !== turn || !entry) throw new RideError('not_found');
      const { intent } = entry;
      if (!intent) return entry; // seen on the chain
      let answer: Sent | null = null;
      try {
        for (const t of entry.tells) await tell(entry, t.id, t.tell);
        if (intent.message === null) await sign(entry, intent.call, town);
        sent = true;
        answer = await link.ask('send', { town: town.number, message: intent.message!, signature: intent.signature! });
      } catch (error) {
        if (!(error instanceof TownError)) {
          if (!sent) drop();
          throw error;
        }
        if (!sent) {
          drop();
          throw new RideError(error.code === 'no_town' ? 'town_restarted' : 'no_answer');
        }
        if (error.code !== 'silent' && error.code !== 'broken') {
          drop();
          throw new RideError('not_allowed_now');
        }
      }
      if (answer?.sent === 'refused') {
        drop();
        await refresh([id]).catch(() => {});
        throw new RideError(refusal(answer));
      }
      if (answer?.sent === 'sign_again') change(() => { intent.message = null; intent.signature = null; });
      await refresh([id]).catch((error: unknown) => {
        if (error instanceof NotGenuine) setTrouble('wrong');
      });
      const after = find(id);
      if (after && !after.intent) return after;
      if (after && chainRide(after) && chainRide(after)!.state !== intent.stateBefore) { // something else happened first
        drop();
        throw new RideError('not_allowed_now');
      }
      if (round >= TRIES.length) throw new RideError('not_known_yet');
      await pause(TRIES[round]!);
    }
  }

  /** The signature is saved before anything is sent. */
  async function sign(entry: Entry, call: SavedCall, town: NonNullable<Part['town']>): Promise<void> {
    const me = myAddress();
    if (!wallet || wallet.address() !== me) throw new RideError('signed_out');
    const { blockhash } = await link.ask('blockhash', { town: town.number });
    if (!isAddress(blockhash)) {
      setTrouble('wrong');
      throw new RideError('not_genuine');
    }
    const message = messageFor(entry, call, town, me, blockhash);
    const signature = await wallet.sign(message);
    change(() => { Object.assign(entry.intent!, { message: toBase64(message), signature: toBase64(signature), sentAt: realNow() }); });
    await saver.settled();
  }

  /** Decisions of which nobody knows yet whether they arrived: from before a reload, or after a long silence. */
  async function recover(): Promise<void> {
    for (const { id, intent } of [...world.entries]) {
      if (!intent || busy.has(id)) continue;
      busy.add(id);
      try {
        await refresh([id]);
        const entry = find(id);
        if (!entry?.intent) continue;
        const state = chainRide(entry)?.state ?? 'none';
        if (state !== intent.stateBefore || realNow() - intent.sentAt > TOO_OLD) change(() => { entry.intent = null; }); // the entry stays: it may still arrive
        else await deliver(id);
      } catch (error) {
        if (!(error instanceof RideError || error instanceof TownError)) throw error;
      } finally {
        busy.delete(id);
      }
    }
  }

  // --- News ---

  async function takeNews(news: News): Promise<void> {
    const { town } = world;
    if (!town || !Array.isArray(news.items) || !Array.isArray(news.changed) || !Number.isSafeInteger(news.n)) throw new NotGenuine('Not news');
    checkClock(news.clock);
    const mine = turn;
    const fresh = news.items.filter((i) => i.n > world.after).sort((a, b) => a.n - b.n); // the same item twice counts once
    let request = world.request;
    for (const item of fresh) {
      if (item.what === 'request') request = await checkedRequest(item.request).catch((error: unknown) => {
        if (error instanceof NotGenuine) return null; // nobody is asked to drive on the strength of it
        throw error;
      });
      if (item.what === 'request_gone' && request?.id === item.ride) request = null;
      if (item.what === 'drives') checkDrive(item.drive);
    }
    if (stopped || mine !== turn) return;
    setClock(news.clock);
    const changed = world.entries.filter((e) => news.changed.includes(e.id)).map((e) => e.id);
    if (fresh.length > 0 || news.n > world.after || request !== world.request) {
      change(() => {
        for (const item of fresh) hear(item);
        world.request = request;
        world.after = Math.max(world.after, news.n);
      });
    }
    if (news.changed.length > 0) await refresh(changed);
    if (world.request) await stillAsked();
  }

  function hear(item: NewsItem): void {
    const entry = find(item.ride) ?? (world.request?.id === item.ride ? world.request : undefined);
    if (!entry) return;
    const by = entry.side === 'rider' ? 'driver' : 'rider';
    switch (item.what) {
      case 'drives': entry.drive = item.drive; return;
      case 'digits': entry.heard = String(item.digits); entry.heardN = item.n; return;
      case 'digits_checked':
        entry.checked = { n: item.n, right: item.right === true };
        if (!item.right) entry.wrongDigits += 1;
        return;
      case 'problem':
        entry.report = { kind: item.kind, by, askedCents: item.askedCents, at: item.at };
        entry.said.push({ by, at: item.at, words: item.words });
        return;
      case 'words': entry.said.push({ by, at: item.at, words: item.words }); return;
      case 'stopped': entry.stoppedAt ??= item.metersFromDropoff;
    }
  }

  async function checkedRequest(request: Request): Promise<Entry> {
    const town = townOf();
    const { ride, rideId, terms, salt, route, approach, rider } = request;
    const { accounts } = await link.ask('accounts', { town: town.number, keys: [ride, dollarsAddress(town.mint, ride)] });
    const [account, vault] = (accounts ?? []).map(raw);
    if (!account || !vault) throw new NotGenuine('Not booked');
    const chain = decodeRide(account);
    checkRequest(request, chain, decodeDollars(vault, town.mint, ride), myAddress(), town.mint);
    const quote = quoteFare({ id: `price-${ride}`, meters: terms.meters, seconds: terms.seconds });
    if (quote.totalCents !== terms.fareCents) throw new NotGenuine('A fare that does not follow from the way');
    const me = world.me;
    return {
      id: ride, rideId, side: 'driver', terms, salt, route, approach, quote, rider,
      driver: { id: me?.id ?? '', firstName: me?.firstName ?? '', photo: null, ridesCompleted: 0, ridesAllGood: 0, car: { colorName: { en: '', es: '' }, colorHex: '', make: '', model: '', plate: '', wheelchairReady: false } },
      number: null, account: toBase64(account.data), heldCents: chain.fareCents, announced: NOTHING_ANNOUNCED,
      drive: null, heard: null, heardN: 0, answeredN: 0, checked: null, wrongDigits: 0, report: null, said: [], stoppedAt: null,
      unsafeAt: null, unsafeFrom: null, endedHere: null, intent: null, tells: [], seen: false,
    };
  }

  /** A request lapses with the program's clock, or when the rider takes the booking back. */
  async function stillAsked(): Promise<void> {
    const { request } = world;
    const ride = request && view(request);
    if (ride && ride.stateDeadlineAt !== null && now() >= ride.stateDeadlineAt) change(() => { world.request = null; });
  }

  // --- What the rider's phone does by itself at the car ---

  async function atTheCar(): Promise<void> {
    for (const entry of [...world.entries]) {
      if (entry.side !== 'rider' || !entry.number || entry.unsafeAt !== null || entry.intent || busy.has(entry.id)) continue;
      if (chainRide(entry)?.state !== 'arrived') continue;
      if (entry.heardN <= entry.answeredN) {
        if (entry.heardN === 0) await tell(entry, 'number', { what: 'digits', digits: entry.number });
        continue;
      }
      const { heardN, heard, number } = entry;
      if (heard!.replace(/[\s-]/g, '') === number) {
        await carry(entry.id, { call: 'start_trip' }, may({ type: 'pin_tried', by: 'driver', matches: true })).catch(ignoreRideErrors);
      } else {
        await tell(entry, `wrong-${heardN}`, { what: 'wrong_digits' });
        change(() => {
          const current = find(entry.id);
          if (!current || current.answeredN >= heardN) return;
          current.answeredN = heardN;
          current.wrongDigits += 1;
        });
      }
    }
  }

  /** Refuses whatever the rules refuse, before anything is signed. */
  const may = (event: Parameters<typeof step>[1]) => (ride: Ride): void => {
    const result = step(ride, event, now());
    if (!result.ok) throw new RideError(result.error);
  };

  /** Under a safety report nobody ends the trip on the chain. In the app it is over when the car is there. */
  function endHeldTrips(): void {
    clearTimeout(heldTimer);
    const held = world.entries.filter((e) => e.unsafeAt !== null && e.unsafeFrom === 'in_trip' && e.endedHere === null);
    const over = held.flatMap((e) => { const drive = driveNow(e); return drive && driveEnd(drive) <= chainNow() ? [{ e, at: driveEnd(drive) }] : []; });
    if (over.length > 0) change(() => { for (const { e, at } of over) { e.endedHere = at; e.stoppedAt ??= 0; } });
    if (held.length > over.length && !stopped) heldTimer = setTimeout(endHeldTrips, 1000);
  }

  // --- The connection ---

  async function connect(): Promise<void> {
    const account = world.signedIn!;
    const mine = turn;
    const opened = await wallets.open(account);
    if (stopped || mine !== turn) return;
    if (opened.address() !== myAddress()) change(() => otherKey(world, opened.address()));
    const me = myAddress();
    checkHello(await link.ask('hello', {}));
    const town = await link.ask('join', { me });
    checkTown(town, me);
    if (stopped || mine !== turn) return;
    wallet = opened;
    if (world.town && world.town.number !== town.number) throw new TownError('no_town');
    const { number, genesis, mint, payer, screenOffset, neighborsCanDecide } = town;
    if (world.town && (world.town.mint !== mint || world.town.payer !== payer || world.town.screenOffset !== screenOffset)) throw new NotGenuine('The town has changed');
    setClock(town.clock);
    change(() => { world.town = { number, genesis, mint, payer, screenOffset, neighborsCanDecide: neighborsCanDecide === true }; });
    await refresh();
    if (world.desk.online) await link.ask('online', { town: number, on: true, at: world.desk.at });
  }

  /** Runs as long as this person is signed in. Whatever goes wrong is said on the screen and tried again. */
  async function listen(stop: AbortController, looked: () => void): Promise<void> {
    let connected = false;
    let failures = 0;
    while (!stopped && !stop.signal.aborted) {
      const began = realNow();
      let quiet = false;
      try {
        const suspect = trouble === 'wrong';
        if (!connected || suspect) await connect(); // a town that was wrong once has to prove everything again
        connected = true;
        looked();
        await recover();
        await atTheCar();
        const news = await link.ask('news', { town: world.town!.number, after: world.after, wait: failures === 0 }, { patience: LONG_POLL, stop: stop.signal });
        if (stop.signal.aborted) return;
        await takeNews(news);
        endHeldTrips();
        quiet = news.items.length === 0 && news.changed.length === 0;
        failures = 0;
        if (suspect || trouble !== 'wrong') setTrouble(null); // not if it has become wrong while this answer was on its way
      } catch (error) {
        if (stop.signal.aborted || stopped) return;
        failures += 1;
        if (error instanceof TownError && error.code === 'no_town') setTrouble('restarted');
        else if (error instanceof NotGenuine) setTrouble('wrong');
        else if (failures > 1) setTrouble('gone');
        connected = connected && !(error instanceof TownError && error.code !== 'silent');
        looked();
        await pause(Math.min(4000, 400 * 2 ** failures));
      }
      if (quiet && realNow() - began < 250) await pause(250);
    }
  }

  /** After signing in or out, here or in another tab. */
  function begin(): void {
    clearTimeout(heldTimer);
    listening?.abort();
    listening = null;
    turn += 1;
    wallet = null;
    clock = null;
    shown = world.time;
    trouble = null;
    if (!world.signedIn || stopped) return;
    listening = new AbortController();
    const { signal } = listening;
    const mine = listening;
    proved = new Promise((looked) => {
      signal.addEventListener('abort', () => looked());
      void listen(mine, looked);
    });
  }

  const unwatch: Unsubscribe | undefined = input.watch?.(TOWN_KEY, adopt);
  begin();
  if (forgetsAt(world) !== Infinity) publish();

  return {
    world: () => world,
    chance,
    now,
    chainNow,
    offset,
    change,
    find,
    view,
    may,
    carry,
    tell,
    before,
    refresh,
    townOf,
    begin,
    endHeldTrips,
    speed: (): 1 | 10 | 60 => clock?.said.speed ?? 1,
    trouble: () => trouble,
    busy: (id: string) => busy.has(id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** For work that puts another person's part in place, or an empty one. */
    changePerson<T>(work: () => T): T {
      const someone = world.signedIn !== null;
      const result = change(() => {
        const done = work();
        world.stamp = { ...world.stamp, revision: world.stamp.revision + 1000 }; // wins over whatever another tab does at this moment
        return done;
      });
      begin();
      if (someone) input.forget?.();
      return result;
    },
    era: (): string => `${world.stamp.life}/${turn}`,
    eraseDrafts: (): Promise<void> => eraseDrafts(storage, PRACTICE_KEY),
    /** Forgets the rides and the money of a town that is gone, keeps who the person is, and joins the new one. */
    startAgain(): void {
      change(() => {
        const { me } = world;
        Object.assign(world, freshPart(), { me });
      });
      begin();
    },
    async reset(forgetKeys: (accounts: readonly string[]) => Promise<void>): Promise<void> {
      const accounts = world.accounts.map((a) => a.id);
      world = freshWorld({ since: Math.max((world.stamp.since ?? 0) + 1, realNow()), revision: 0, by: tab, life: chance.code() });
      begin();
      await forgetKeys(accounts);
      await eraseDrafts(storage, PRACTICE_KEY);
      publish();
      input.forget?.();
    },
    stop(): void {
      stopped = true;
      clearTimeout(heldTimer);
      clearTimeout(codeTimer);
      listening?.abort();
      unwatch?.();
      listeners.clear();
    },
    saved: (): Promise<void> => saver.settled(),
    notSaved: saver.failing,
  };
}

const driveEnd = ({ startAt, driveMs, stopShare, holdMs }: Drive): number => startAt + Math.ceil(driveMs * stopShare) + holdMs;
const raw = (a: Account | null): RawAccount | null => a && { owner: a.owner, data: fromBase64(a.data) };
const ignoreRideErrors = (error: unknown): void => { if (!(error instanceof RideError)) throw error; };
