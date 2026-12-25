import type { Ride } from '@blockassist/core';
import { quoteFare, step } from '@blockassist/core';
import type { Account, Base64, Clock, Drive, News, NewsItem, Request, Sent, Tell } from '../../../../town/protocol';
import { RideError, type Unsubscribe } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { createChance } from '../sim/chance';
import { cleanCopies, createSaver, eraseDrafts, readSaved, setAside, type KeyValueStorage, type WatchStorage } from '../sim/storage';
import { STORAGE_KEY as PRACTICE_KEY } from '../sim/engine';
import { forgetOld, forgetsAt } from '../sim/codes';
import { joinNotes } from '../sim/notes';
import { isNewer } from '../sim/world';
import type { Wallet, WalletService } from '../wallet/types';
import { announcedIn, isOver } from './announced';
import { checkCase, checkFile, myPanel } from './cases';
import { isDone, messageFor, messageOf, refusal } from './calls';
import { NotGenuine, decodeDollars, decodeRide, type ChainRide, type RawAccount } from './chain/accounts';
import { fromBase64, toBase64, type Address } from './chain/bytes';
import { JURY_CONFIG, decodePanel, decodePool, decodePoolsPosted, panelAddress, poolAddress, type ChainPanel } from './chain/jury';
import type { Instruction } from './chain/message';
import { dollarsAddress } from './chain/programs';
import { checkClock, checkHello, checkNews, checkRequest, checkRequestShape, checkRide, checkTown, goesOnFrom, isAddress } from './genuine';
import { forgetAway, forgetRiders, isAnswered, isUnderWay, willForget } from './forget';
import { merged } from './join';
import { linesOf } from './lines';
import { WrongDraw, checkDecision, checkLater, checkPanel, panelsOf, repeatDraw, type Lists } from './panels';
import { TO_FOUND_A_TOWN, TownError, type Link } from './link';
import { readWorld } from './readWorld';
import { chainRide, driveNow, rideView } from './view';
import { NOTHING_ANNOUNCED, NOTHING_DRAWN, QUOTES_KEPT, endRequest, freshWorld, giveUp, otherKey, startAnew, type Case, type Entry, type Intent, type Part, type SavedCall, type World } from './world';

/** Apart from everything of practice mode, which erases only what begins with "blockassist." */
export const TOWN_KEY = 'blockassist-town.world';

/**
 * What is wrong with the town, if anything. 'restarted': it was started again and knows nothing of this person's rides.
 * 'full': as many other people as it can take have rides there. 'draw': this app has repeated a draw of neighbors and got
 * other people.
 */
export type Trouble = 'gone' | 'restarted' | 'full' | 'wrong' | 'draw';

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
  left?: (cases: readonly Case[], me: Address) => void; // a new town has answered, and these belong to the old one
}

export type TownEngine = Awaited<ReturnType<typeof openTownEngine>>;

const AT_A_TIME = 20; // accounts in one question
const NUMBER_LATE = 30_000; // a panel is there and nobody tells the number it was drawn with
const STEP_WAITS = 500; // looks, 20 ms apart: how long a person's next step waits for the one before
const TRIES = [300, 1000, 2500]; // milliseconds between looking again whether something has arrived
const TOO_OLD = 3 * 60_000; // a message can arrive only while its block is young, about 90 seconds. After twice that it cannot any more
const LONG_POLL = 30_000;
const LOOK_AGAIN = 60_000;

export async function openTownEngine(input: EngineInput) {
  const { storage, link, wallets, realNow, language } = input;
  const pause = input.pause ?? ((ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); }));
  const chance = createChance(input.random);
  const listeners = new Set<() => void>();
  const tellAll = (): void => { for (const listener of [...listeners]) listener(); };
  const saver = createSaver(storage, TOWN_KEY, tellAll);
  const tab = chance.code();
  const saved = await readSaved(storage, TOWN_KEY);
  const known = readWorld(saved, realNow());
  const damaged = known?.damaged ?? (saved ? [saved] : []);
  if (damaged.length > 0) await setAside(storage, TOWN_KEY, ...damaged);
  else await cleanCopies(storage, TOWN_KEY);
  let world: World = known?.world ?? freshWorld({ revision: 0, by: tab, life: chance.code() });
  let trouble: Trouble | null = null;
  let stopped = false;
  let turn = 0; // changes whenever somebody else signs in; answers to earlier questions are then dropped
  let wallet: Wallet | null = null;
  let clock: { said: Clock; at: number } | null = null;
  let shown = 0;
  let listening: AbortController | null = null;
  let codeTimer: ReturnType<typeof setTimeout> | undefined;
  let riderTimer: ReturnType<typeof setTimeout> | undefined;
  let lost = false; // the last question to the town got no answer that counts. Until the first one is back, nobody knows
  let proved: Promise<void> = Promise.resolve(); // the first look at the town after opening the app or signing in, however it ended
  const busy = new Set<string>(); // rides with something under way in this tab
  const behind = new Set<string>(); // rides, or 'money', of which another tab may know more than what this one goes on with. The news of it has been counted, so it is read again
  const unproved = new Map<string, number>(); // rides with a panel whose draw cannot be repeated yet, and since when
  let chores: () => Promise<void> = async () => {}; // what the phone does by itself for cases that were answered
  const lines = new Map<string, symbol[]>(); // steps that wait for their turn, by ride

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
  /** In seconds, as the town has said it last. The chain cannot be behind that; the time worked out from it since may be ahead. */
  const told = (): number => (clock?.said.now ?? 0) / 1000;
  const offset = (): number => world.town?.screenOffset ?? 0;
  const now = (): number => (world.town ? chainNow() + offset() : realNow());

  // --- State ---

  function publish(): void {
    if (stopped) return;
    forgetCodes();
    if (world.town) world.time = chainNow();
    forgetAll();
    world.stamp = { ...world.stamp, revision: world.stamp.revision + 1, by: tab };
    saver.save(JSON.stringify(world));
    tellAll();
  }
  /** Riders whose ride is over. Looks again every minute, also with nobody signed in, as long as there is something left. */
  function forgetAll(): boolean {
    clearTimeout(riderTimer);
    const wall = realNow();
    const others = world.accounts.flatMap((a) => a.part ?? []);
    const gone = [forgetRiders(world, { time: world.time, wall, lost }), ...others.map((part) => forgetAway(part, wall))].includes(true);
    if (!stopped && [world, ...others].some(willForget)) riderTimer = setTimeout(() => { if (forgetAll()) publish(); }, LOOK_AGAIN);
    return gone;
  }
  /** The town has just answered, so the rides under way stand as this phone knows them. Not saved for its own sake. */
  function inTouch(): void {
    lost = false;
    for (const entry of world.entries) {
      const chain = entry.side === 'driver' && chainRide(entry);
      if (chain && isUnderWay(chain)) entry.readAt = realNow();
    }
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
  const view = (entry: Entry): Ride | null => rideView(entry, { offset: offset(), lang: language(), now: chainNow() });
  const myAddress = (): Address => world.accounts.find((a) => a.id === world.signedIn)?.address ?? '';

  function adopt(text: string | null): void {
    const read = readWorld(text, realNow());
    if (stopped || !read || read.damaged.length > 0) return;
    const other = read.world;
    if (isNewer(world.stamp, other.stamp)) {
      const noted = joinNotes(world, other);
      const all = merged(world, other);
      noteBehind(world, other);
      if (!noted && all === world) saver.save(JSON.stringify(world));
      else {
        world = all;
        publish();
      }
      return void readBehind();
    }
    if (!isNewer(other.stamp, world.stamp)) return;
    const noted = joinNotes(other, world);
    const left = other.signedIn !== world.signedIn || other.stamp.life !== world.stamp.life || (world.town !== null && other.town !== null && other.town.number !== world.town.number);
    const { quotes } = world;
    if (!left) noteBehind(other, world);
    world = merged(other, world);
    const joined = noted || world !== other;
    // A price that this tab has just shown must still be there when its person taps on it. The other tab need not know it.
    if (!left) world.quotes = [...world.quotes.filter((q) => !quotes.some((mine) => mine.quote.id === q.quote.id)), ...quotes].slice(-QUOTES_KEPT);
    if (!joined) tellAll();
    if (left) {
      input.forget?.();
      begin();
    }
    if (joined) publish();
    void readBehind();
    void lookAgain(text);
  }

  function noteBehind(newer: World, older: World): void {
    if (newer.signedIn !== older.signedIn || newer.stamp.life !== older.stamp.life) return;
    if (newer.freeCents !== older.freeCents) behind.add('money');
    for (const one of [...older.entries, ...older.cases]) {
      const same = [...newer.entries, ...newer.cases].find((n) => n.id === one.id);
      const [known, now] = [chainRide(one), same ? chainRide(same) : null];
      const goesOn = known === null || (now !== null && goesOnFrom(known, now)); // if not, it knew more, or the town has told the two of them different things
      if (!goesOn || (same?.account === one.account && same.panels.join() !== one.panels.join())) behind.add(one.id);
    }
  }
  /** Tried again with the next news if the town does not answer. */
  async function readBehind(): Promise<void> {
    const ids = [...behind];
    if (ids.length === 0 || stopped) return;
    await refresh().then(() => ids.forEach((id) => behind.delete(id)), () => {});
  }

  /** This tab may have saved its older state on top before it heard of `text`, and the other one may be closed by now. */
  async function lookAgain(text: string | null): Promise<void> {
    await saver.settled();
    const there = await storage.getItem(TOWN_KEY).catch(() => text);
    if (there !== text) adopt(there);
  }

  // --- Reading the chain ---

  type Thing = Entry | Case;
  interface Read { thing: Thing; chain: ChainRide; bytes: Base64; heldCents: number; panels: Base64[] }

  const isCase = (thing: Thing): thing is Case => 'file' in thing;
  /**
   * What is still of interest: everything but rides that are paid out and cases that are over for good. A booking that was sent and
   * never seen may still turn up.
   */
  const live = (thing: Thing): boolean => (isCase(thing) ? !thing.left && (thing.announced.settled === null || (thing.ballot !== null && !thing.closed)) : thing.account === null || thing.heldCents > 0);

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

  /** What is known of these. If that changes while an answer is being checked, the answer is old and must not be taken over. */
  const standing = (some: readonly Thing[]): string => JSON.stringify([world.freeCents, some.map(({ id }) => {
    const entry = find(id);
    const now = entry ?? world.cases.find((c) => c.id === id);
    return now && [now.account, now.panels, entry?.heldCents];
  })]);

  /**
   * The accounts of all rides as if they were read at one moment. If that takes more than one question, this person's
   * money is asked for each time and must not have moved in between. What belongs to one ride stays together.
   */
  async function readAtOnce(town: number, money: Address, rides: readonly Address[][]): Promise<{ clock: Clock; accounts: Map<Address, RawAccount | null> }> {
    const questions: Address[][] = [[money]];
    for (const keys of rides) {
      if (questions.at(-1)!.length + keys.length > AT_A_TIME) questions.push([money]);
      questions.at(-1)!.push(...keys);
    }
    const found = new Map<Address, RawAccount | null>();
    let clock: Clock;
    let before: string | null = null;
    for (const keys of questions) {
      const answer = await link.ask('accounts', { town, keys });
      if (answer.accounts?.length !== keys.length) throw new NotGenuine('Not one answer for each account');
      const now = JSON.stringify(answer.accounts[0]);
      if (before !== null && now !== before) throw new NotGenuine('The money has moved in between');
      before = now;
      answer.accounts.forEach((account, i) => found.set(keys[i]!, raw(account)));
      clock = answer.clock;
    }
    return { clock: clock!, accounts: found };
  }

  async function readAll(also: readonly string[], since = new Map<string, number>()): Promise<void> {
    const { town } = world;
    if (!town) return;
    const mine = turn;
    const me = myAddress();
    const dollars = dollarsAddress(town.mint, me);
    const things: Thing[] = [...world.entries, ...world.cases].filter((t) => live(t) || also.includes(t.id));
    /** A ride, the money it holds, and its panels from the moment there can be any: their addresses follow from the time of the report. */
    const keysOf = (thing: Thing): Address[] => {
      const disputedAt = since.get(thing.id) ?? chainRide(thing)?.disputedAt ?? null;
      const panels = disputedAt === null ? [] : ([0, 1] as const).map((round) => panelAddress({ ride: thing.id, disputedAt, round }));
      return [thing.id, ...(isCase(thing) ? [] : [dollarsAddress(town.mint, thing.id)]), ...panels];
    };
    const before = standing(things);
    const { clock: then, accounts } = await readAtOnce(town.number, dollars, things.map(keysOf));
    const at = (key: Address): RawAccount | null => accounts.get(key) ?? null;
    const money = at(dollars);
    const freeCents = money ? decodeDollars(money, town.mint, me) : 0;
    const read: Read[] = [];
    let whole = true; // every ride can be taken in
    for (const thing of things) {
      const found = isCase(thing) ? readCase(thing, at(thing.id)) : readRide(thing, at(thing.id), at(dollarsAddress(town.mint, thing.id)), town.mint);
      if (!found) continue;
      const { disputedAt } = found.chain;
      if (disputedAt !== null && keysOf(thing).length < (isCase(thing) ? 3 : 4)) { // reported since the last time: now its panels too, all at one moment
        since.set(thing.id, disputedAt);
        return readAll(also, since);
      }
      const panels = disputedAt === null ? [] : await provedPanels(thing, found.chain, ([0, 1] as const).map((round) => at(panelAddress({ ride: thing.id, disputedAt, round }))));
      if (panels) read.push({ ...found, panels });
      else whole = false;
    }
    const announced = new Map<string, Entry['announced']>();
    for (const { thing, chain, bytes, panels } of read) {
      const unexplained = (chain.disputedAt !== null || isOver(chain)) && (bytes !== thing.account || (isOver(chain) && !thing.announced.settled));
      const said = unexplained ? announcedIn(await link.ask('history', { town: town.number, ride: thing.id }), thing.id, chain) : thing.announced;
      if (unexplained) announced.set(thing.id, said);
      checkDecision(chain, said, panels);
      if (isCase(thing)) {
        checkCase({ ...thing, account: bytes, announced: said, panels }, town.mint, me);
      }
    }
    if (stopped || mine !== turn) return;
    if (standing(things) !== before) return readAll(also, since);
    if (freeCents < expected(read, announced)) throw new NotGenuine('Money is missing');
    setClock(then);
    take(read, announced, freeCents, whole);
  }

  function readCase(thing: Case, account: RawAccount | null): Omit<Read, 'panels'> | null {
    if (!account) throw new NotGenuine('A case about no ride');
    if (thing.tooEarly) throw new NotGenuine('A vote was asked for before its time');
    const chain = decodeRide(account);
    const before = chainRide(thing);
    if (before && !goesOnFrom(before, chain)) throw new NotGenuine('The past has changed');
    return { thing, chain, bytes: toBase64(account.data), heldCents: 0 };
  }

  function readRide(entry: Entry, ride: RawAccount | null, vault: RawAccount | null, mint: Address): Omit<Read, 'panels'> | null {
    if (!ride) {
      if (entry.account !== null) throw new NotGenuine('A ride has disappeared');
      return null;
    }
    const chain = decodeRide(ride);
    const before = chainRide(entry);
    checkRide(chain, { ride: entry.id, terms: entry.terms, salt: entry.salt }, mint, entry.forgotten && before?.termsHash);
    const heldCents = vault ? decodeDollars(vault, mint, entry.id) : 0;
    if (heldCents < (isOver(chain) ? chain.riderDueCents + chain.driverDueCents : chain.fareCents)) throw new NotGenuine('The fare is not there');
    if (before && !goesOnFrom(before, chain)) throw new NotGenuine('The past has changed');
    return { thing: entry, chain, bytes: toBase64(ride.data), heldCents };
  }

  /**
   * The panels of a ride, after repeating every draw that is new. Null while the number of a draw has not been told yet:
   * then nothing new about this ride is shown, for a moment.
   */
  async function provedPanels({ id, panels, numbers }: Thing, chain: ChainRide, accounts: readonly (RawAccount | null)[]): Promise<Base64[] | null> {
    const known = panelsOf({ panels, numbers, noDraw: null });
    const proved: Base64[] = [];
    let first: ChainPanel | null = null;
    for (const [i, account] of accounts.entries()) {
      if (!account) {
        if (!known[i]) break;
        if (!isOver(chain)) throw new NotGenuine('A panel has disappeared');
        proved.push(panels[i]!); // cleared away after the end
        continue;
      }
      const panel = decodePanel(account);
      checkPanel(panel, id, i);
      if (known[i]) checkLater(known[i], panel);
      else {
        const number = numbers[panel.round];
        if (number === undefined) {
          const since = unproved.get(id) ?? realNow();
          unproved.set(id, since);
          if (realNow() - since > NUMBER_LATE) throw new WrongDraw('Nobody says how these neighbors were drawn');
          return null;
        }
        repeatDraw(panel, first, chain, fromBase64(number), await listsOf(panel.pool));
      }
      first ??= panel;
      proved.push(toBase64(account.data));
    }
    unproved.delete(id);
    return proved;
  }

  async function listsOf(epoch: number): Promise<Lists> {
    const { accounts } = await link.ask('accounts', { town: world.town!.number, keys: [JURY_CONFIG, poolAddress(epoch), poolAddress(epoch + 1)] });
    const [config, used, next] = (accounts ?? []).map(raw);
    if (!config || !used) throw new WrongDraw('No lists to repeat the draw from');
    return { posted: decodePoolsPosted(config), used: decodePool(used), next: next ? decodePool(next) : null };
  }

  /** What must be there at least: everything the rides account for, except what a ride still owes this person. */
  function expected(read: readonly Read[], announced: ReadonlyMap<string, Entry['announced']>): number {
    let owed = 0;
    const entries = world.entries.map((entry) => {
      const now = read.find((r) => r.thing.id === entry.id);
      if (!now) return entry;
      owed += entry.side === 'rider' ? now.chain.riderDueCents : now.chain.driverDueCents;
      return { ...entry, account: now.bytes, announced: announced.get(entry.id) ?? entry.announced };
    });
    return linesOf({ ...world, entries }).free - owed;
  }

  /** `whole`: every ride was taken in, so that what cannot be explained by rides came from the town. */
  function take(read: readonly Read[], announced: ReadonlyMap<string, Entry['announced']>, freeCents: number, whole: boolean): void {
    let news = false;
    for (const { thing, chain, bytes, heldCents, panels } of read) {
      const current = isCase(thing) ? world.cases.find((c) => c.id === thing.id) : find(thing.id); // another tab may have replaced the object
      if (!current) continue;
      if (!isCase(current) && current.account !== bytes) current.readAt = realNow();
      if (current.account !== bytes || panels.join() !== current.panels.join()) news = true;
      const said = announced.get(thing.id);
      Object.assign(current, { account: bytes, panels }, said ? { announced: said } : {});
      if (isCase(current)) {
        if (isOver(chain) && !current.closed && told() >= (myPanel(current)?.openBy ?? 0)) {
          current.closed = true;
          news = true;
        }
        continue;
      }
      if (current.heldCents !== heldCents) news = true;
      current.heldCents = heldCents;
      if (current.intent && isDone(chain, current.intent.call, current.side)) endOf(current);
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

  const suspect = (): boolean => trouble === 'wrong' || trouble === 'draw';
  const accuse = (error: NotGenuine): void => setTrouble(error instanceof WrongDraw ? 'draw' : 'wrong');

  /** Errors of the town as the screens know them. Before anything is sent, silence means that nothing has happened. */
  async function before<T>(work: () => Promise<T>): Promise<T> {
    await proved;
    try {
      return await work();
    } catch (error) {
      if (error instanceof NotGenuine) {
        accuse(error);
        throw new RideError('not_genuine');
      }
      if (error instanceof TownError) throw new RideError(error.code === 'silent' || error.code === 'broken' ? 'no_answer' : error.code === 'no_town' ? 'town_restarted' : 'not_allowed_now');
      throw error;
    }
  }

  function townOf(): NonNullable<Part['town']> {
    if (!world.signedIn) throw new RideError('signed_out');
    if (suspect()) throw new RideError('not_genuine');
    if (!world.town || !wallet) throw new RideError(trouble === 'full' ? 'town_full' : 'no_answer');
    if (trouble === 'restarted') throw new RideError('town_restarted');
    return world.town;
  }

  const tell = (entry: Entry, id: string, what: Tell): Promise<null> =>
    link.ask('tell', { town: townOf().number, id: `${entry.id}/${id}`, ride: entry.id, tell: what });

  /**
   * Waits until this phone has sent everything for this ride. A page can already show the next step while the one before is
   * still finishing. A report and the amount asked for are two messages, and nothing may come in between. False if it takes too long.
   */
  async function quiet(id: string, most = Infinity): Promise<boolean> {
    let looks = 0;
    for (let i = 0; looks < 3 && i < most; i += 1) {
      looks = busy.has(id) ? 0 : looks + 1;
      await pause(20);
    }
    return looks === 3;
  }

  /** Waits until nothing is under way for this ride, and takes it. Steps that wait go in the order they were made: of two offers, the later one has to arrive last. */
  async function myTurn(id: string): Promise<void> {
    const line = lines.get(id) ?? [];
    lines.set(id, line);
    const me = Symbol(id);
    line.push(me);
    try {
      while (busy.has(id) || line[0] !== me) if (!(await quiet(id, STEP_WAITS))) throw new RideError('not_known_yet');
      busy.add(id);
    } finally {
      line.splice(line.indexOf(me), 1);
    }
  }

  /**
   * One step of a ride: look at it as it is now, let `mayI` refuse, save the decision, sign and send. Resolves when the
   * account shows that it has happened. 'not_known_yet': it was sent and nobody answered; the app goes on looking.
   */
  async function carry(id: string, call: SavedCall, mayI: (ride: Ride) => void, tells: readonly { id: string; tell: Tell }[] = [], also: (entry: Entry) => void = () => {}): Promise<Entry> {
    await myTurn(id);
    try {
      await proved;
      townOf();
      await before(() => refresh([id]));
      const entry = find(id);
      if (!entry) throw new RideError('not_found');
      if (entry.intent && call.call !== 'book_ride') throw new RideError('not_known_yet');
      const chain = chainRide(entry);
      mayI(view(entry)!); // null only for a booking, which asks about the other rides
      change(() => {
        also(entry);
        entry.tells = [...tells];
        entry.intent = { call, stateBefore: chain?.state ?? 'none', message: null, signature: null, decidedAt: realNow(), sentAt: realNow() };
      });
      return await deliver(id, find(id)!.intent!);
    } finally {
      busy.delete(id);
    }
  }

  /** This decision is over. Other tabs that still know it are told by the time it was made. */
  function endOf(entry: Entry): void {
    if (entry.intent) entry.ended = Math.max(entry.ended ?? -Infinity, entry.intent.decidedAt);
    entry.intent = null;
  }

  /**
   * Lets go of a decision. A booking of which nothing has left this phone goes with it; one that was sent stays, and its
   * address is read again and again.
   */
  const letGo = (id: string): void => change(() => {
    const entry = find(id);
    if (entry?.account === null && !entry.sent) giveUp(world, id);
    else if (entry) endOf(entry);
  });

  /** After a while the person may want something else, for instance when the computer was asleep. Nothing is signed or sent for it any more. */
  const mustBeFresh = ({ decidedAt }: Intent): void => {
    if (realNow() - decidedAt > TOO_OLD) throw new RideError('no_answer');
  };

  /**
   * From a saved decision to a step on the chain. Also used after a reload. Once something was sent, no answer of the town
   * counts as "it has not happened", only the chain does. The rides of this person are read there anyway; a booking that
   * is not there may still arrive, so it stays "not known" until it cannot any more, and nothing else is booked meanwhile.
   */
  async function deliver(id: string, { call, stateBefore }: Intent): Promise<Entry> {
    const mine = turn;
    const out = new Set<Base64>(); // what has left this phone and may still arrive. Another tab's decision can take the place of this one
    for (let round = 0; ; round += 1) {
      const entry = find(id);
      if (mine !== turn || !entry) throw new RideError('not_found');
      const { intent } = entry;
      if (!intent) { // it is over: seen on the chain, or another tab has let go of it
        const chain = chainRide(entry);
        if (isDone(chain, call, entry.side)) return entry;
        if (chain && chain.state !== stateBefore) throw new RideError('not_allowed_now');
        throw new RideError(out.size > 0 || !chain ? 'not_known_yet' : 'no_answer');
      }
      let sent = intent.message !== null;
      let no: RideError | null = null;
      try {
        mustBeFresh(intent);
        for (const t of entry.tells) await tell(entry, t.id, t.tell);
        const made = await sign(id, intent.call);
        if (!made) continue; // another tab was first
        sent = true;
        out.add(made.message);
        const { number } = townOf(); // it may have become wrong while the signature was being saved
        const answer = await link.ask('send', { town: number, ...made });
        if (answer.sent === 'refused') no = new RideError(refusal(answer));
        if (answer.sent === 'sign_again') {
          out.delete(made.message); // too old for the chain, for good
          change(() => {
            const now = find(id)?.intent;
            if (now?.message === made.message) Object.assign(now, { message: null, signature: null });
          });
        }
      } catch (error) {
        const silent = error instanceof TownError && (error.code === 'silent' || error.code === 'broken');
        if (!sent && out.size === 0 && !find(id)?.sent) {
          letGo(id);
          throw error instanceof TownError ? new RideError(error.code === 'no_town' ? 'town_restarted' : 'no_answer') : error;
        }
        if (!(error instanceof TownError)) throw error instanceof RideError ? new RideError('not_known_yet') : error;
        if (!silent) no = new RideError('not_allowed_now');
      }
      const looked = await refresh([id]).then(() => true, (error: unknown) => {
        if (error instanceof NotGenuine) accuse(error);
        return false;
      });
      const after = find(id);
      if (after?.account && !after.intent && isDone(chainRide(after), call, after.side)) return after;
      const chain = after && chainRide(after);
      if (looked && chain && (no || chain.state !== intent.stateBefore)) { // it has not happened, or something else happened first
        letGo(id);
        throw no ?? new RideError('not_allowed_now');
      }
      if (no) change(() => { const now = find(id)?.intent; if (now) now.refused = true; });
      if (no || round >= TRIES.length) throw new RideError('not_known_yet');
      await pause(TRIES[round]!);
    }
  }

  interface SignedMessage { message: Base64; signature: Base64 }
  /** Checks the wallet, asks for a block and signs. Not while something is wrong with the town. */
  async function signed(build: (me: Address, blockhash: string) => Uint8Array | null): Promise<SignedMessage | null> {
    const town = townOf();
    const me = myAddress();
    if (!wallet || wallet.address() !== me) throw new RideError('signed_out');
    const { blockhash } = await link.ask('blockhash', { town: town.number });
    if (!isAddress(blockhash)) {
      setTrouble('wrong');
      throw new RideError('not_genuine');
    }
    const message = build(me, blockhash);
    return message && { message: toBase64(message), signature: toBase64(await wallet.sign(message)) };
  }

  /** What to send for this decision. The signature is saved before anything is sent. Null if the decision is gone. */
  async function sign(id: string, call: SavedCall): Promise<SignedMessage | null> {
    const saved = (): SignedMessage | null => { const now = find(id)?.intent; return now?.message ? { message: now.message, signature: now.signature! } : null; };
    if (!saved()) {
      const made = await signed((me, blockhash) => { const entry = find(id); if (!entry?.intent) return null; mustBeFresh(entry.intent); return messageFor(entry, call, townOf(), me, blockhash); });
      if (made && !saved()) change(() => { // else another tab was faster, and its bytes count
        const now = find(id);
        if (!now?.intent) return;
        Object.assign(now.intent, made, { sentAt: realNow() });
        if (now.account === null) now.sent = true;
        if (call.call === 'accept_ride') now.saidYes = true;
      });
      await saver.settled();
    }
    return saved();
  }

  /**
   * One call of the jury program. It is not saved: what is to be sent follows from the panel's account and the answer on
   * this phone, and the program takes the same thing only once.
   */
  async function once(build: (payer: Address) => Instruction): Promise<Sent> {
    for (let round = 0; ; round += 1) {
      if (stopped) throw new RideError('no_answer'); // nothing is read any more, so nobody knows what is still to be sent
      const made = await signed((_me, blockhash) => messageOf(build(townOf().payer), townOf(), blockhash));
      const answer = await link.ask('send', { town: townOf().number, ...made! });
      if (answer.sent !== 'sign_again' || round >= TRIES.length) return answer;
    }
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
        const time = realNow();
        if (Math.max(entry.intent.sentAt, entry.intent.decidedAt) > time) change(() => { // the clock on the wall was set back: wait again from now on
          const { sentAt, decidedAt } = entry.intent!;
          Object.assign(entry.intent!, { sentAt: Math.min(sentAt, time), decidedAt: Math.min(decidedAt, time) });
        });
        const chain = chainRide(entry);
        const over = chain !== null && (chain.state !== intent.stateBefore || intent.refused === true);
        if (over || time - entry.intent.sentAt > TOO_OLD) letGo(id);
        else if (!intent.refused) await deliver(id, intent);
      } catch (error) {
        if (!(error instanceof RideError || error instanceof TownError)) throw error;
      } finally {
        busy.delete(id);
      }
    }
  }

  // --- News ---

  async function takeNews(news: News, withClock = true): Promise<void> {
    const { town } = world;
    if (!town || !Array.isArray(news.items) || !Array.isArray(news.changed) || !Number.isSafeInteger(news.n)) throw new NotGenuine('Not news');
    checkClock(news.clock);
    const mine = turn;
    news.items.forEach(checkNews);
    const fresh = news.items.filter((i) => i.n > world.after).sort((a, b) => a.n - b.n); // the same item twice counts once
    if (!news.changed.every((key) => typeof key === 'string')) throw new NotGenuine('Not news');
    const asked: Entry[] = [];
    for (const item of fresh) {
      if (item.what === 'request' && world.desk.online) asked.push(...await checkedRequest(item.request).then((entry) => [entry], (error: unknown) => {
        if (error instanceof NotGenuine) return []; // nobody is asked to drive on the strength of it
        throw error;
      }));
      if (item.what === 'invited') checkFile(item.file);
    }
    if (stopped || mine !== turn) return;
    const changed = world.entries.filter((e) => news.changed.includes(e.id)).map((e) => e.id);
    const again = [...behind];
    if (fresh.length > 0 || news.n > world.after) {
      change(() => {
        for (const item of fresh) hear(item);
        for (const entry of asked) {
          // While this was looked at, the person may have stopped, or answered in another tab: that one may show the next offer by now.
          if (!world.desk.online || isAnswered(world, entry.id)) continue;
          if (world.request?.id !== entry.id) endRequest(world); // or a tab that is still looking at the one before puts it back
          world.request = entry;
        }
        world.after = Math.max(world.after, news.n);
      });
    }
    const unsettled = unproved.size > 0 || again.length > 0 || world.entries.some((e) => e.account === null);
    // The new time comes together with the accounts as they are then: a deadline that is over says something else once
    // everybody's answers to it are known.
    if (news.changed.length > 0 || unsettled || fresh.some((i) => NEIGHBOR_NEWS.includes(i.what))) {
      await refresh(changed);
      again.forEach((id) => behind.delete(id));
    } else if (withClock) setClock(news.clock);
    if (world.request) await stillAsked();
  }

  function hear(item: NewsItem): void {
    if (item.what === 'drawn' || item.what === 'no_draw' || item.what === 'invited') return hearOfNeighbors(item);
    if (item.what === 'request_gone') return endRequest(world, item.ride);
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

  /** Word of a draw. About a ride that is not the person's own it means that they are one of the ten. */
  function hearOfNeighbors(item: Extract<NewsItem, { what: 'drawn' | 'no_draw' | 'invited' }>): void {
    let thing: Thing | undefined = find(item.ride) ?? world.cases.find((c) => c.id === item.ride);
    if (!thing) {
      if (item.what === 'no_draw') return;
      thing = { id: item.ride, round: 0, file: null, account: null, announced: NOTHING_ANNOUNCED, ballot: null, left: false, ...NOTHING_DRAWN() };
      world.cases.push(thing);
    }
    if (item.what === 'drawn') thing.numbers = { ...thing.numbers, [item.round]: item.signature };
    if (item.what === 'no_draw') thing.noDraw = item.why;
    if (item.what === 'invited' && isCase(thing)) Object.assign(thing, { round: item.round, file: item.file });
  }

  async function checkedRequest(request: Request): Promise<Entry> {
    const town = townOf();
    checkRequestShape(request);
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
      intent: null, tells: [], seen: false, ...NOTHING_DRAWN(),
    };
  }

  /** A request lapses with the program's clock, or when the rider takes the booking back. */
  async function stillAsked(): Promise<void> {
    const { request } = world;
    const ride = request && view(request);
    if (ride && ride.stateDeadlineAt !== null && now() >= ride.stateDeadlineAt) change(() => endRequest(world));
  }

  // --- What the rider's phone does by itself at the car ---

  async function atTheCar(): Promise<void> {
    for (const entry of [...world.entries]) {
      if (entry.side !== 'rider' || !entry.number || entry.intent || busy.has(entry.id)) continue;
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

  // --- The connection ---

  async function connect(): Promise<void> {
    const account = world.signedIn!;
    const mine = turn;
    const opened = await wallets.open(account);
    if (stopped || mine !== turn) return;
    if (opened.address() !== myAddress()) change(() => otherKey(world, opened.address()));
    const me = myAddress();
    checkHello(await link.ask('hello', {}));
    const town = await link.ask('join', { me }, { patience: TO_FOUND_A_TOWN });
    checkTown(town, me);
    if (stopped || mine !== turn) return;
    wallet = opened;
    const another = world.town !== null && world.town.number !== town.number;
    if (another && !world.leaving) throw new TownError('no_town');
    const { number, genesis, mint, payer, screenOffset, neighborsCanDecide } = town;
    if (!another && world.town && (world.town.mint !== mint || world.town.payer !== payer || world.town.screenOffset !== screenOffset)) throw new NotGenuine('The town has changed');
    if (another) {
      turn += 1; // no answer about the old town counts any more
      shown = 0;
      input.left?.(world.cases, me);
    }
    const joined = { number, genesis, mint, payer, screenOffset, neighborsCanDecide: neighborsCanDecide === true };
    // A town that does not fit is asked again and again. Only the first time is there anything to save, for the other tabs too.
    // `leaving` may come from another tab. It has to go, or the next new town would take the rides away unasked.
    const first = clock === null || world.leaving || JSON.stringify(world.town) !== JSON.stringify(joined);
    setClock(town.clock);
    if (first) change(() => {
      if (another) {
        startAnew(world);
        world.stamp = { ...world.stamp, revision: world.stamp.revision + 1000 }; // wins over what another tab still says of the old town
      }
      world.town = joined;
      world.leaving = false;
    });
    if (trouble === 'restarted') setTrouble(null); // or nothing could be sent for the rides that are still under way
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
        const suspicious = suspect();
        // A town that was wrong once has to prove everything again. And whoever began again in another tab may have closed it.
        if (!connected || suspicious || world.leaving) await connect();
        connected = true;
        looked();
        if (!suspicious) {
          await recover();
          await atTheCar();
          await chores();
        }
        const news = await link.ask('news', { town: world.town!.number, after: world.after, wait: failures === 0 && !suspicious }, { patience: LONG_POLL, stop: stop.signal });
        if (stop.signal.aborted) return;
        await takeNews(news);
        if (!suspect()) inTouch();
        quiet = news.items.length === 0 && news.changed.length === 0;
        failures = 0;
        if (suspicious || !suspect()) setTrouble(null); // not if it has become wrong while this answer was on its way
      } catch (error) {
        if (stop.signal.aborted || stopped) return;
        failures += 1;
        if (error instanceof TownError && error.code === 'no_town') setTrouble('restarted');
        else if (error instanceof TownError && error.code === 'full') setTrouble('full');
        else if (error instanceof NotGenuine) accuse(error);
        else if (failures > 1) setTrouble('gone');
        connected = connected && !(error instanceof TownError && error.code !== 'silent');
        lost = true;
        if (forgetAll()) publish(); // nobody may ever say that a request has lapsed, or that a ride is over
        looked();
        await pause(Math.min(4000, 400 * 2 ** failures));
      }
      if (quiet && realNow() - began < 250) await pause(250);
    }
  }

  /** After signing in or out, here or in another tab. */
  function begin(): void {
    listening?.abort();
    listening = null;
    turn += 1;
    wallet = null;
    clock = null;
    unproved.clear();
    behind.clear();
    shown = world.time;
    trouble = world.leaving ? 'restarted' : null;
    lost = false;
    forgetAll();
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
  if (forgetsAt(world) !== Infinity || (saved !== null && JSON.stringify(world) !== saved)) publish(); // what was forgotten while reading goes from the phone at once

  return {
    world: () => world,
    me: myAddress,
    realNow,
    once,
    /** What to do with every look at the town, after the rides. */
    also(work: () => Promise<void>): void { chores = work; },
    chance,
    now,
    chainNow,
    told,
    offset,
    change,
    find,
    view,
    may,
    carry,
    tell,
    before,
    refresh,
    /**
     * What is new by now, without waiting: words are only in the news, not in the accounts. The clock stays as it is until
     * the accounts are read, or a deadline would be over on the page before anybody's answer to it is known.
     */
    hearNow: async (): Promise<void> => takeNews(await link.ask('news', { town: townOf().number, after: world.after, wait: false }), false),
    townOf,
    begin,
    speed: (): 1 | 10 | 60 => clock?.said.speed ?? 1,
    trouble: () => trouble,
    quiet,
    pause,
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
    /**
     * Joins the new town, keeps who the person is, and forgets the rides and the money of the old one, but only once a new
     * one has answered. If it is the old one after all, everything is still there, or a fare could be paid twice.
     */
    startAgain(): void {
      if (world.leaving) return;
      change(() => { world.leaving = true; });
      begin();
    },
    startingAgain: (): boolean => world.leaving,
    async reset(eraseAll: (accounts: readonly string[]) => Promise<void>): Promise<void> {
      const accounts = world.accounts.map((a) => a.id);
      world = freshWorld({ since: Math.max((world.stamp.since ?? 0) + 1, realNow()), revision: 0, by: tab, life: chance.code() });
      begin();
      await saver.settled(); // so that nothing older is written after it
      await eraseAll(accounts);
      await eraseDrafts(storage, PRACTICE_KEY);
      publish();
      input.forget?.();
    },
    stop(): void {
      stopped = true;
      clearTimeout(codeTimer);
      clearTimeout(riderTimer);
      listening?.abort();
      unwatch?.();
      listeners.clear();
    },
    saved: (): Promise<void> => saver.settled(),
    notSaved: saver.failing,
  };
}

const NEIGHBOR_NEWS: readonly string[] = ['drawn', 'no_draw', 'invited'];
function raw(a: Account | null): RawAccount | null {
  try {
    return a && { owner: a.owner, data: fromBase64(a.data) };
  } catch {
    throw new NotGenuine('Not an account');
  }
}
const ignoreRideErrors = (error: unknown): void => { if (!(error instanceof RideError)) throw error; };
