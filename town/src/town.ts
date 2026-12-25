import { base58 } from '@scure/base';
import { RULES, isCents, newRide, nextDeadline, pinFromRandom, pinMatches, quoteFare, signWordFor, step, suggestRefund } from '@blockassist/core';
import type { Driver, LngLat, Person, Ride, RideEvent, Role } from '@blockassist/core';
import { CAST_DRIVERS, CAST_RIDERS, canTake, chooseDriver, myPracticeCar } from '../../app/src/adapters/sim/cast';
import { createChance } from '../../app/src/adapters/sim/chance';
import { carryOut, heard, plan } from '../../app/src/adapters/sim/people';
import type { Script, Sim } from '../../app/src/adapters/sim/sim';
import { hurry, legEnd, metersLeft } from '../../app/src/adapters/sim/travel';
import { NOT_KEPT, isClosed, keepsWords } from '../../app/src/adapters/sim/forget';
import { createRoads, minutesUntilPickup } from '../../app/src/adapters/sim/trips';
import { answerWords, complaintWords } from '../../app/src/adapters/sim/words';
import { freshPart, isRiding, stageOf, type Entry, type Leg, type Task, type World } from '../../app/src/adapters/sim/world';
import { publicSpotNear } from '../../app/src/adapters/geo/areas';
import { createPlaces } from '../../app/src/adapters/geo/places';
import { createRouter } from '../../app/src/adapters/geo/router';
import { termsHash } from '../../app/src/adapters/town/terms';
import { RideError } from '../../app/src/ports';
import type { Calls, Clock, DriverFound, ErrorCode, News, NewsItem, NextTrip, Sent, Skipped, Step, Tell, Told, Town as TownInfo, TownDriver, Trip, Words } from '../protocol';
import { createBeacons, createNumbers, type Beacons } from './beacons';
import type { Chain, Outcome } from './chain';
import { createCourt, type Due, type NeighborScript } from './court';
import { found } from './found';
import { readSigned, type Action } from './guard';
import { differences, sends, signerOf, type OnChain } from './mirror';
import { BEFORE_OPENING, createProblems } from './problems';
import type { Programs } from './programs';
import { centsIn, genesisOf, ids, Keypair, mintTo, PublicKey, sdk, signBytes, signed, UNITS_PER_CENT, type TransactionInstruction } from './solana';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;
/**
 * The town lives in the past, so that the public random numbers its panels will need exist already. Every skip to a payment
 * uses up three of these days, and a ride that goes to neighbors up to ten.
 */
export const SCREEN_OFFSET = 180 * DAY;
export const START_CENTS = 100_00;
const MOST_AT_ONCE = 1000_00;
const LONGEST_NAP = MINUTE;
const NEWS_WAIT = 20 * SECOND;
const EVENT_MARK = Buffer.from('e445a52e51cb9a1d', 'hex'); // in front of every event a program announces

export class TownError extends Error { constructor(public code: ErrorCode) { super(code); } }

/** What the town keeps of a ride besides the simulator's own entry. */
interface Link {
  on: OnChain;
  rider: PublicKey;
  driver: PublicKey;
  told: { problem?: Extract<Tell, { what: 'problem' }>; stopped?: number | null }; // waits for the transaction it belongs to
  digits: string | null; // read out by the person who rides
}

type Job = { at: number; ride: string | null; instructions: TransactionInstruction[]; signers: Keypair[] };

export interface TownInput {
  chain: Chain;
  programs: Programs;
  me: string;
  number: number;
  realNow?: () => number;
  random?: () => number;
  beacons?: Beacons;
  problems?: number; // of played people, waiting for neighbors when the town opens
  newKey?: () => Keypair; // tests only
  script?: Script & NeighborScript; // tests only: fixes what the played people would otherwise decide by chance
}

export type Town = Awaited<ReturnType<typeof openTown>>;

const MOST_WAIT = 6000; // for a number from outside. The app gives up after 8 seconds; the next question goes on from there

/**
 * One person's town. The rules are applied twice: here, by the same engine as in practice mode, so that the played
 * people know what they can do, and by the program on the chain. After every step both are compared; the town stops
 * if they ever differ. Whatever the person does arrives as a signed message, and counts only once the chain took it.
 */
export async function openTown(input: TownInput) {
  const { chain, me, number, realNow = Date.now, random = Math.random, beacons = createBeacons(realNow), problems: ready = 0, newKey = () => Keypair.generate(), script = {} } = input;
  const myKey = new PublicKey(me);
  const chance = createChance(random);
  const opensAt = Math.floor((realNow() - SCREEN_OFFSET) / SECOND);
  const startsAt = opensAt - (ready > 0 ? BEFORE_OPENING / SECOND : 0);
  const people = await found(chain, input.programs, myKey, startsAt, START_CENTS, newKey);
  const { mint, payer, bank, riders, drivers } = people;

  const net = { getJson: () => Promise.reject(new Error('the town never asks the internet')), remote: false };
  const places = createPlaces(net);
  const roads = createRoads(places, createRouter(net), chance);
  const world: World = {
    version: 1, stamp: { revision: 0, by: '', life: '' }, accounts: [], signedIn: me, code: null, unclaimed: null, ...freshPart(realNow()),
  };
  const { clock, desk } = world;
  clock.at = startsAt * SECOND;

  const links = new Map<string, Link>();
  const trips = new Map<string, Trip>(); // told, but not booked yet
  const cars: { key: string; at: LngLat; found: DriverFound }[] = [];
  const balances = new Map<string, number>([[me, START_CENTS]]); // what the rules say everybody should have
  const history = new Map<string, Step[]>();
  const answers = new Map<string, Sent>(); // by signature, so that the same bytes get the same answer
  const heardOf = new Set<string>();
  const jobs: Job[] = [];
  const touched = new Set<string>(); // rides to compare with the chain
  let looking = false;
  let broken: string | null = null;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  // --- News ---

  let n = 0;
  const items: NewsItem[] = [];
  const changedAt = new Map<string, number>();
  let fresh: { items: Omit<NewsItem, 'n'>[]; changed: Set<string> } = { items: [], changed: new Set() };
  const waiters = new Set<() => void>();
  const say = (ride: string, told: Told): void => { fresh.items.push({ ...told, at: time(), ride } as Omit<NewsItem, 'n'>); };

  /**
   * What a driver's phone no longer needs of a rider is not told again, however far back it asks. The request goes as soon
   * as it is answered: whoever said yes has saved it before. The items themselves stay, because "Skip ahead" counts them.
   */
  function forgetRider({ side, ride }: Entry): void {
    if (side !== 'driver') return;
    const nothing: Words = { en: NOT_KEPT, es: NOT_KEPT };
    const drop = <T extends Omit<NewsItem, 'n'>>(told: T): T => {
      const item = told as unknown as Told & { ride: string; at: number };
      if (item.ride !== ride.id) return told;
      if (item.what === 'request') return { n: (told as Partial<NewsItem>).n, at: item.at, ride: ride.id, what: 'forgotten' } as unknown as T;
      if (item.what === 'digits') return { ...told, digits: '' };
      if ((item.what === 'words' || item.what === 'problem') && item.words && !keepsWords(ride.problem?.kind, isClosed(ride))) return { ...told, words: nothing };
      return told;
    };
    items.forEach((item, i) => { items[i] = drop(item); });
    fresh.items = fresh.items.map(drop);
  }

  function publish(): void {
    n += 1;
    for (const key of fresh.changed) changedAt.set(key, n);
    for (const item of fresh.items) items.push({ ...item, n: (n += 1) } as NewsItem);
    fresh = { items: [], changed: new Set() };
    for (const wake of [...waiters]) wake();
  }

  // --- Clock: the simulator's, in chain time ---

  /** A request waits for a real person, so it runs at normal speed; the program gives them three minutes. */
  const beingAsked = (): boolean => world.entries.some((e) => e.side === 'driver' && e.ride.state === 'searching');
  const rate = (): number => (beingAsked() ? 1 : clock.speed * Math.max(1, ...world.entries.map((e) => (e.ride.stateDeadlineAt === null ? 1 : hurry(e)))));
  const time = (): number => Math.floor(clock.at / SECOND) * SECOND; // the programs count whole seconds, so everybody does

  let toldTime = 0; // the latest anybody was told. The programs never see an earlier one after that, or a vote opened in time would be refused
  let inTurn = false;

  function wallClock(): number {
    const real = realNow();
    if (real < clock.realAt) clock.realAt = real; // the computer's clock was set back
    return real;
  }

  const passed = new Map<string, number>(); // the last limit of each ride with neighbors, because nobody is told when it passes
  function upcoming(): Due | null {
    const due: Due[] = [];
    for (const entry of [...world.entries, ...problems.entries()]) {
      if (entry.ride.state === 'panel') {
        due.push(...court.due(entry));
        continue;
      }
      const deadline = nextDeadline(entry.ride);
      if (deadline === null) continue;
      due.push({ at: deadline, run: () => perform(entry, { type: 'tick' }) });
      const { leg } = entry;
      if (leg && !leg.done) due.push({ at: legEnd(leg), run: () => { leg.done = true; } });
      for (const task of entry.tasks) due.push({ at: task.at, run: () => runTask(entry, task) });
    }
    due.push(...problems.due());
    if (desk.offerAt !== null) due.push({ at: desk.offerAt, run: () => { desk.offerAt = null; void findRequest(); } });
    return due.reduce<Due | null>((first, d) => (first && first.at <= d.at ? first : d), null);
  }

  async function catchUp(): Promise<boolean> {
    for (let happened = false; ; happened = true) {
      const real = wallClock();
      const speed = rate();
      const next = upcoming();
      const reach = Math.max(toldTime, clock.at + (real - clock.realAt) * speed);
      if (!next || next.at > reach) {
        clock.at = Math.max(clock.at, reach);
        clock.realAt = real;
        return happened;
      }
      if (next.at > clock.at) {
        clock.realAt = Math.min(real, clock.realAt + (next.at - clock.at) / speed);
        clock.at = next.at;
      }
      await next.run();
      if (next.ends) passed.set(next.ends, next.at);
      if (next.stops) { // the computer may have been asleep for much longer
        clock.realAt = real;
        return true;
      }
    }
  }

  /** Stops at news, and at a draw whose number is on its way if the draw is for this ride or would become impossible: then that number is the answer. */
  async function jump(target: number, news: () => boolean, ride: string | null = null): Promise<number | null> {
    while (!news()) {
      const next = upcoming();
      const step = Math.min(next?.at ?? target, target);
      const late = [...world.entries, ...problems.entries()].flatMap((e) => court.late(e) ?? []).find((l) => l.ride === ride || l.last < step);
      if (late) return late.number;
      if (!next || next.at > target) {
        clock.at = Math.max(clock.at, target);
        return null;
      }
      clock.at = Math.max(clock.at, next.at);
      await next.run();
      if (next.ends) passed.set(next.ends, next.at);
    }
    return null;
  }

  const clockNow = (): Clock => {
    const speed = rate();
    const until = upcoming()?.at ?? null;
    // In the middle of a turn the speed may still change, so nothing is added to the time the turn began with.
    const reach = Math.max(toldTime, inTurn ? clock.at : clock.at + (wallClock() - clock.realAt) * speed);
    const now = Math.floor(Math.min(reach, Math.max(clock.at, until ?? Infinity)));
    toldTime = Math.max(toldTime, now);
    return { now, rate: speed, until, speed: clock.speed };
  };

  function arm(): void {
    clearTimeout(timer);
    const next = upcoming();
    if (stopped || broken || !next) return;
    const wait = Math.ceil((next.at - clock.at) / rate() - (wallClock() - clock.realAt));
    timer = setTimeout(() => { void exclusive(() => {}).catch(() => {}); }, Math.min(LONGEST_NAP, Math.max(0, wait)));
  }

  // --- Rides ---

  const sim: Sim = {
    world: () => world, time, lang: () => 'en', chance,
    script,
    perform: (entry, event) => perform(entry, event),
    later(entry, what, fromSeconds, toSeconds, neighbor) {
      const at = time() + chance.between(fromSeconds * SECOND, toSeconds * SECOND);
      const deadline = nextDeadline(entry.ride) ?? Infinity;
      entry.tasks.push({ at: Math.min(at, deadline - 1), do: what, ...(neighbor ? { neighbor } : {}) });
    },
  };

  const linkOf = (entry: Entry): Link => links.get(entry.ride.id)!;
  /** The driver is at the car, and has not heard the digits yet or not whether they were right. The phone does that by itself. */
  const waitsForPhone = (entry: Entry): boolean => entry.side === 'rider' && entry.ride.state === 'arrived' && entry.ride.pinAttempts < RULES.start.maxPinAttempts
    && (linkOf(entry).digits === null || !entry.tasks.some((t) => t.do === 'type_number'));
  const find = (ride: string): Entry | undefined => world.entries.find((e) => e.ride.id === ride) ?? problems.entries().find((e) => e.ride.id === ride);
  /** A ride the person books, takes or pays for. Problems of others are not theirs to act on. */
  const findMine = (ride: string): Entry | undefined => world.entries.find((e) => e.ride.id === ride);

  function follow(ride: Ride, event: RideEvent): Ride {
    const result = step(ride, event, time());
    if (!result.ok) throw new RideError(result.error);
    return result.ride;
  }

  /** `phone`: the person did it, and the chain has taken it already. Otherwise it is sent now, in the order it happens. */
  function perform(entry: Entry, event: RideEvent, phone = false): void {
    if (event.type !== 'tick') perform(entry, { type: 'tick' });
    const before = entry.ride;
    const after = follow(before, event);
    if (after === before) return;
    const heldByApp = before.held !== null || after.held !== null; // the program knows no safety hold: nothing is sent any more
    if (!phone) {
      const link = linkOf(entry);
      const role = signerOf(event);
      const signer = role === null ? payer : keyFor(role === 'rider' ? link.rider : link.driver);
      const instruction = heldByApp ? null : sends(event, before, after, link.on, signer.publicKey);
      if (instruction) queue(entry.ride.id, [instruction], signer);
      tellOf(entry, event, after);
    }
    put(entry, after);
  }

  function keyFor(who: PublicKey): Keypair {
    const key = [...riders, ...drivers].find((k) => k.publicKey.equals(who));
    if (!key) throw new RideError('wrong_person'); // the person's own key is on their phone only
    return key;
  }

  function queue(ride: string | null, instructions: TransactionInstruction[], ...signers: Keypair[]): void {
    jobs.push({ at: time() / SECOND, ride, instructions, signers: [payer, ...signers.filter((s) => s !== payer)] });
  }

  function put(entry: Entry, ride: Ride): void {
    const before = entry.ride;
    const stage = stageOf(before);
    entry.ride = ride;
    if (stageOf(ride) === stage) return;
    entry.tasks = [];
    if (entry.side === 'driver' && before.state === 'searching' && ride.state === 'cancelled') {
      desk.missed += 1;
      say(ride.id, { what: 'request_gone' });
    }
    // The next request looks for them near there. Never at that very spot: its way to the pickup would show where the last rider got out.
    if (entry.side === 'driver' && ride.state === 'ended') desk.at = publicSpotNear(ride.dropoff.at);
    forgetRider(entry);
    if (ride.settlement && !before.settlement) {
      payOut(entry);
      if (before.state === 'panel') court.over(entry);
    }
    if (ride.state === 'panel') {
      if (before.state !== 'panel') court.begin(entry);
      return;
    }
    if (entry.side === 'reviewer') return; // everything about it is written in its story
    const leg = entry.leg;
    plan(sim, entry);
    if (entry.leg && entry.leg !== leg) say(ride.id, { what: 'drives', to: ride.state === 'on_the_way' ? 'pickup' : 'dropoff', drive: driveOf(entry.leg) });
  }

  function payOut(entry: Entry): void {
    const { on, rider, driver } = linkOf(entry);
    const { refundCents, driverCents } = entry.ride.settlement!;
    const sides = [{ to: sdk.RideParty.Rider, payee: rider, cents: refundCents }, { to: sdk.RideParty.Driver, payee: driver, cents: driverCents }];
    for (const { to, payee, cents } of sides) {
      if (cents === 0) continue;
      queue(entry.ride.id, [
        sdk.createUsdcAtaIx(payer.publicKey, payee, mint),
        sdk.payOutRideIx(ids, { signer: payer.publicKey, ride: on.ride, usdcMint: mint, to, payee }),
      ]);
      balances.set(payee.toBase58(), (balances.get(payee.toBase58()) ?? 0) + cents);
    }
  }

  /** What the other person's phone would tell this one, besides what is on the chain. */
  function tellOf({ ride: { id }, side }: Entry, event: RideEvent, after: Ride): void {
    if (side === 'reviewer') return;
    if (event.type === 'end') say(id, { what: 'stopped', metersFromDropoff: event.metersFromDropoff });
    if (event.type === 'statement') {
      const { kind } = after.problem!;
      const rule = suggestRefund(after)?.ruleId ?? null;
      say(id, { what: 'words', words: both((lang) => answerWords(event.by, kind, rule, lang)) });
    }
    if (event.type === 'report' && event.by !== side) {
      const rule = event.kind === 'wrong_place' ? 'ended_short' : 'very_late';
      say(id, { what: 'problem', kind: event.kind, askedCents: event.askedCents, words: both((lang) => complaintWords(rule, lang)) });
    }
  }

  function runTask(entry: Entry, task: Task): void {
    entry.tasks = entry.tasks.filter((t) => t !== task);
    try {
      if (task.do === 'type_number') typeDigits(entry);
      else carryOut(sim, entry, task);
      if (task.do === 'read_number') say(entry.ride.id, { what: 'digits', digits: entry.number });
    } catch (error) {
      if (!(error instanceof RideError)) throw error; // a played person tried something the rules do not allow now
    }
  }

  /** The driver types what the rider has read out. The rider's phone compares, and only it can start the trip. */
  function typeDigits(entry: Entry): void {
    const { digits } = linkOf(entry);
    if (digits === null) return; // not heard yet: planned again as soon as it is
    say(entry.ride.id, { what: 'digits', digits: script.typesNumber?.(digits, entry.ride.pinAttempts) ?? digits });
  }

  // --- Requests, for a person who drives ---

  const mayDrive = (): boolean => desk.online && !world.entries.some((e) => isRiding(e.ride));

  function tidy(): void {
    if (!mayDrive()) desk.offerAt = null;
    else if (desk.offerAt === null && !looking) {
      const pause = desk.missed < 3 ? chance.between(5, 9) : Math.min(600, 30 * 2 ** (desk.missed - 3));
      desk.offerAt = time() + pause * SECOND;
    }
  }

  async function findRequest(): Promise<void> {
    looking = true;
    const request = await roads.request(desk.at).catch(() => null);
    await exclusive(() => {
      looking = false;
      if (!request || !mayDrive()) return;
      const { pickup, dropoff, route, approach } = request;
      const cast = chance.pick(CAST_RIDERS);
      const key = riders[CAST_RIDERS.indexOf(cast)]!;
      const { needs, ...person } = cast;
      const rider: Person = { ...person, id: key.publicKey.toBase58() };
      const rideId = chance.bytes();
      const salt = chance.bytes();
      const ride = sdk.ridePda(ids, key.publicKey, rideId);
      const { totalCents: fareCents } = quoteFare({ id: ride.toBase58(), meters: route.meters, seconds: route.seconds });
      const trip: Trip = {
        ride: ride.toBase58(), salt: Buffer.from(salt).toString('base64'), route, approach,
        terms: { fareCents, driver: me, rider: rider.id, pickup, dropoff, meters: route.meters, seconds: route.seconds, needs, pickupMinutes: minutesUntilPickup(approach) },
      };
      const hash = termsHash(salt, trip.terms);
      bookFor(key, trip, rideId, hash);
      booked(trip, 'driver', rider, null, hash).number = pinFromRandom(chance.bytes());
      say(trip.ride, { what: 'request', request: { ...trip, rideId: Buffer.from(rideId).toString('base64'), rider } });
    }).catch(() => {});
  }

  /** A played rider gets the test dollars for one ride and pays them in. */
  function bookFor(rider: Keypair, { ride, terms }: Trip, rideId: Uint8Array, hash: Uint8Array): void {
    const { fareCents } = terms;
    queue(ride, mintTo(payer.publicKey, mint, bank.publicKey, rider.publicKey, fareCents), bank);
    balances.set(terms.rider, (balances.get(terms.rider) ?? 0) + fareCents);
    queue(ride, [sdk.bookRideIx(ids, {
      payer: payer.publicKey, rider: rider.publicKey, driver: new PublicKey(terms.driver), usdcMint: mint, rideId, fare: BigInt(fareCents) * UNITS_PER_CENT, termsHash: hash,
    })], rider);
  }

  function booked(trip: Trip, side: Entry['side'], rider: Person, driver: Driver | null, hash: Uint8Array): Entry {
    const { terms, route, approach } = trip;
    const { pickup, dropoff, needs, pickupMinutes } = terms;
    const quote = quoteFare({ id: `price-${trip.ride}`, meters: terms.meters, seconds: terms.seconds });
    const now = time();
    const entry: Entry = {
      side, driver, approach, pickupMinutes, trip: 'smooth', leg: null, tasks: [], invited: [], accepted: [], answers: 0, numberRead: false, number: '', file: null,
      // On the chain the driver is named already and has three minutes, not five.
      ride: { ...newRide({ id: trip.ride, pickup, dropoff, route, quote, needs, rider }, now), stateDeadlineAt: now + RULES.clocks.acceptTimeout * SECOND },
    };
    links.set(trip.ride, {
      on: { ride: new PublicKey(trip.ride), fareCents: terms.fareCents, termsHash: hash }, rider: new PublicKey(terms.rider), driver: new PublicKey(terms.driver), told: {}, digits: null,
    });
    balances.set(terms.rider, (balances.get(terms.rider) ?? 0) - terms.fareCents);
    if (side === 'reviewer') return entry;
    world.entries.push(entry);
    plan(sim, entry);
    return entry;
  }

  // --- The person ---

  const mePerson: Person = { id: me, firstName: '', photo: null, ridesCompleted: 0, ridesAllGood: 0 };

  /** Would the rules let the person do this now, and is it their part? The program checks again. */
  function allowed(actions: Action[]): void {
    const [{ call, about: ride, args }] = actions as [Action];
    if (isNeighbors(call)) {
      if (!court.find(problems.entries(), ride)) throw new TownError('not_now');
      return;
    }
    if (call === 'book_ride') {
      const trip = trips.get(ride);
      const { terms } = trip ?? {};
      const wanted = terms && Buffer.concat([new PublicKey(terms.driver).toBuffer(), unitBytes(terms.fareCents), termsHash(Buffer.from(trip!.salt, 'base64'), terms)]);
      if (actions.length !== 1 || !wanted?.equals(args.subarray(32))) throw new TownError('not_now'); // the driver was told something else, or nothing
      return;
    }
    const entry = findMine(ride);
    if (!entry || entry.ride.held) throw new TownError('not_now');
    // The program has never heard of the digits, so it would start the trip.
    if (actions.some((a) => a.call === 'start_trip') && entry.ride.pinAttempts >= RULES.start.maxPinAttempts) throw new TownError('not_now');
  }

  /** The chain has taken these. The same thing now happens in the town, and the others hear of it. */
  function happened({ call, about: ride, args }: Action): void {
    if (isNeighbors(call)) return court.happened(court.find(problems.entries(), ride)!, call, ride, args);
    if (call === 'book_ride') {
      const trip = trips.get(ride)!;
      trips.delete(ride);
      const cast = CAST_DRIVERS[drivers.findIndex((k) => k.publicKey.toBase58() === trip.terms.driver)]!;
      const next = world.nextTrip;
      world.nextTrip = 'smooth';
      const entry = booked(trip, 'rider', mePerson, next === 'no_driver' ? null : driverOf(cast), termsHash(Buffer.from(trip.salt, 'base64'), trip.terms));
      entry.trip = next;
      return;
    }
    const entry = find(ride)!;
    const { told } = linkOf(entry);
    const by = entry.side as Role;
    const cents = args.length >= 8 ? Number(args.readBigUInt64LE(0) / UNITS_PER_CENT) : 0;
    const act = (event: RideEvent): void => perform(entry, event, true);
    switch (call) {
      case 'accept_ride':
        if (world.nextTrip !== 'no_driver') {
          entry.trip = world.nextTrip;
          world.nextTrip = 'smooth';
        }
        desk.missed = 0;
        return act({
          type: 'driver_accepts', by: 'driver', driver: { ...mePerson, car: myPracticeCar('en') }, signWord: signWordFor(ride), promisedPickupAt: time() + entry.pickupMinutes * MINUTE,
        });
      case 'cancel_ride': return act({ type: 'cancel', by });
      case 'mark_arrived': return act({ type: 'driver_arrives', by: 'driver' });
      case 'start_trip': return act({ type: 'pin_tried', by: 'driver', matches: true });
      case 'end_trip': return act({ type: 'end', by, metersFromDropoff: told.stopped === undefined ? metersLeft(entry, time(), chance) : told.stopped });
      case 'confirm': return act({ type: 'all_good', by: 'rider' });
      case 'open_dispute': {
        const { kind = 'something_else', words = null } = told.problem ?? {};
        return act({ type: 'report', by, kind, askedCents: cents, statement: words });
      }
      case 'make_offer':
        act({ type: 'offer', by, refundCents: cents });
        return heard(sim, entry, 'offer');
      case 'accept_offer': return act({ type: 'accept_offer', by, refundCents: cents });
      case 'concede': return act({ type: 'concede', by });
      case 'ask_panel': return act({ type: 'ask_panel', by });
    }
  }

  function told(entry: Entry, tell: Tell): void {
    const by = entry.side as Role;
    const link = linkOf(entry);
    switch (tell.what) {
      case 'trip': return;
      case 'digits':
        if (by === 'driver') return tryDigits(entry, tell.digits);
        if (entry.ride.state !== 'arrived') throw new RideError('not_allowed_now');
        link.digits = tell.digits;
        if (!entry.tasks.some((t) => t.do === 'type_number')) sim.later(entry, 'type_number', 8, 12);
        return;
      case 'wrong_digits':
        if (by !== 'rider') throw new RideError('wrong_person');
        perform(entry, { type: 'pin_tried', by: 'driver', matches: false }, true);
        if (entry.ride.pinAttempts < RULES.start.maxPinAttempts) sim.later(entry, 'type_number', 4, 7);
        return;
      case 'problem':
        if (tell.askedCents !== null) { // counts when the dispute is on the chain
          if (tell.kind === 'lost_item') throw new RideError('invalid_amount');
          link.told.problem = tell;
          return;
        }
        perform(entry, { type: 'report', by, kind: tell.kind, askedCents: null, statement: tell.words }, true);
        return heard(sim, entry, 'report');
      case 'words': return perform(entry, { type: 'statement', by, text: tell.text }, true);
      case 'stopped': link.told.stopped = tell.metersFromDropoff; return;
      case 'unsafe': return perform(entry, { type: 'safety_report', by }, true);
    }
  }

  /** The person drives and has typed what the rider read out. The rider's phone is the town's, so it signs the start. */
  function tryDigits(entry: Entry, typed: string): void {
    const right = pinMatches(typed, entry.number);
    perform(entry, { type: 'pin_tried', by: 'driver', matches: right }); // sends start_trip if they are right
    const triesLeft = RULES.start.maxPinAttempts - entry.ride.pinAttempts;
    say(entry.ride.id, { what: 'digits_checked', right, triesLeft });
    if (triesLeft === 0) sim.later(entry, 'give_up', 15, 25);
  }

  // --- The chain ---

  /** Sends what has happened since the last time, in order and each at its own moment, and compares the two records. */
  async function drain(): Promise<void> {
    while (jobs.length > 0) {
      const { at, ride, instructions, signers } = jobs.shift()!;
      await chain.setTime(at);
      const { bytes, writes } = signed(await chain.blockhash(), instructions, signers);
      const outcome = await chain.send(bytes);
      if (!outcome.ok) throw new Error(`the chain refused the town: ${outcome.old ? 'old blockhash' : `${outcome.reason} by ${outcome.program}`}`);
      record(ride, at, bytes, writes, outcome);
      if (ride) touched.add(ride);
    }
    for (const ride of touched) await compare(ride);
    touched.clear();
  }

  /** One transaction of the town that may be refused, right after everything that has happened before it. */
  async function sendNow(ride: string, instructions: TransactionInstruction[]): Promise<Outcome> {
    await drain();
    await chain.setTime(time() / SECOND);
    const { bytes, writes } = signed(await chain.blockhash(), instructions, [payer]);
    const outcome = await chain.send(bytes);
    if (outcome.ok) {
      record(ride, time() / SECOND, bytes, writes, outcome);
      touched.add(ride); // compared as soon as the town's own record says the same
    }
    return outcome;
  }

  function record(ride: string | null, at: number, bytes: Buffer, writes: string[], outcome: Extract<Outcome, { ok: true }>): void {
    const entry = ride === null ? null : find(ride);
    // Nobody tells the person about a problem of others before they are asked to help with it.
    if (!entry || court.knows(entry)) for (const key of writes) if (key !== payer.publicKey.toBase58()) fresh.changed.add(key);
    if (!ride) return;
    const events = outcome.inner.filter((data) => Buffer.from(data, 'base64').subarray(0, 8).equals(EVENT_MARK));
    const signature = base58.encode(bytes.subarray(1, 65));
    history.set(ride, [...(history.get(ride) ?? []), { at: at * SECOND, signature, events }]);
  }

  async function compare(ride: string): Promise<void> {
    const entry = find(ride)!;
    if (entry.ride.held) return;
    const { on, rider, driver } = linkOf(entry);
    const wallets = [on.ride, rider, driver].map((owner) => sdk.usdcAta(mint, owner).toBase58());
    const data = (await chain.accounts([ride, ...wallets, ...court.keysOf(entry)])).map((a) => a && Buffer.from(a.data, 'base64'));
    const [account, ...money] = data;
    const wrong = account ? differences(entry.ride, sdk.decodeRide(account)) : ['the ride is not on the chain'];
    const should = [entry.ride.settlement ? 0 : on.fareCents, balances.get(rider.toBase58()) ?? 0, balances.get(driver.toBase58()) ?? 0];
    should.forEach((cents, i) => {
      if (centsIn(money[i] ?? null) !== cents) wrong.push(`${['held', 'rider', 'driver'][i]}: ${cents} cents here, ${centsIn(money[i] ?? null)} on-chain`);
    });
    wrong.push(...court.differences(entry, data.slice(4)));
    if (wrong.length > 0) throw new Error(`the records differ for ${ride}: ${wrong.join('; ')}`);
  }

  // --- One thing at a time ---

  let last: Promise<unknown> = Promise.resolve();
  let justNow = false; // something was due at the start of this turn, and nobody has heard of it yet

  /** First everything that is due, then `work`, then all of it goes to the chain; only then does anybody hear of it. */
  function exclusive<T>(work: () => T | Promise<T>): Promise<T> {
    const turn = last.then(async () => {
      if (broken || stopped) throw new TownError('broken');
      inTurn = true;
      try {
        const due = await catchUp();
        justNow = due;
        await drain();
        try {
          return await work();
        } finally {
          tidy();
          await drain();
          await problems.tidy(); // forgets what is over, so only once the chain has all of it
          if (due || fresh.items.length > 0 || fresh.changed.size > 0) publish();
          arm();
        }
      } catch (error) {
        if (error instanceof TownError) throw error;
        if (error instanceof RideError) throw new TownError('not_now');
        if (stopped) throw new TownError('broken'); // it was ended while this was under way
        broken = error instanceof Error ? error.message : String(error);
        console.error(`Town ${number} has stopped: ${broken}`);
        publish();
        throw new TownError('broken');
      } finally {
        inTurn = false;
      }
    });
    last = turn.catch(() => {});
    return turn;
  }

  /** For changes that move the clock differently from now on: everybody has to look at it again. */
  const change = (work: () => void | Promise<void>): Promise<null> => exclusive(async () => {
    await work();
    fresh.changed.add('clock');
    return null;
  });

  const driverOf = (cast: (typeof CAST_DRIVERS)[number]): Driver => {
    const { roomyTrunk: _, helpsToDoor: __, car, ...person } = cast;
    return { ...person, id: driverKey(cast), car: { ...car, colorName: car.colorName.en } };
  };
  const driverKey = (cast: (typeof CAST_DRIVERS)[number]): string => drivers[CAST_DRIVERS.indexOf(cast)]!.publicKey.toBase58();
  const infoOf = (cast: (typeof CAST_DRIVERS)[number]): TownDriver => ({ ...driverOf(cast), car: { ...cast.car } });

  const numbers = createNumbers(beacons, () => { void exclusive(() => {}).catch(() => {}); });
  const court = createCourt({
    me, payer, lists: people.lists, numbers, sim, script, screenOffset: SCREEN_OFFSET, time, queue, put, say,
    keyFor: (who) => keyFor(new PublicKey(who)),
    partiesOf: (entry) => { const { on, rider, driver } = linkOf(entry); return { ride: on.ride, rider, driver }; },
    send: sendNow,
    changed: (keys) => keys.forEach((key) => fresh.changed.add(key)),
    tick: (entry) => perform(entry, { type: 'tick' }),
  });
  const problems = createProblems({
    people, places, roads, chance, court, time, perform,
    book(tale, rider) {
      const { trip, rideId } = tale;
      const hash = termsHash(Buffer.from(trip.salt, 'base64'), trip.terms);
      bookFor(tale.rider, trip, rideId, hash);
      return booked(trip, 'reviewer', rider, null, hash);
    },
    forget(ride) {
      links.delete(ride);
      history.delete(ride);
      court.forget(ride);
      passed.delete(ride);
    },
  }, ready);

  // What others have been through before the person arrives.
  await problems.begin(opensAt * SECOND);
  await jump(opensAt * SECOND, () => false);
  await drain();
  clock.realAt = realNow();
  arm();

  type Ask<C extends keyof Calls> = Omit<Calls[C]['ask'], 'town'>;
  return {
    number, me,
    info: (): Promise<TownInfo> => exclusive(() => ({
      number, genesis: genesisOf(number), mint: mint.toBase58(), payer: payer.publicKey.toBase58(), screenOffset: SCREEN_OFFSET, neighborsCanDecide: true, clock: clockNow(),
    })),
    accounts: ({ keys }: Ask<'accounts'>): Promise<Calls['accounts']['answer']> => exclusive(async () => ({
      accounts: (await chain.accounts(keys)).map((a) => a && { owner: a.owner, data: a.data }), clock: clockNow(),
    })),
    history: ({ ride }: Ask<'history'>): Promise<Step[]> => exclusive(() => history.get(ride) ?? []),
    blockhash: (): Promise<{ blockhash: string }> => exclusive(async () => {
      await chain.setTime(time() / SECOND);
      return { blockhash: await chain.blockhash() };
    }),
    send: ({ message, signature }: Ask<'send'>): Promise<Sent> => exclusive(async () => {
      const known = answers.get(signature);
      if (known) return known;
      const bytes = Buffer.from(message, 'base64');
      const read = readSigned(bytes, payer.publicKey.toBase58(), me);
      if (!read) throw new TownError('not_ours');
      allowed(read.actions);
      await chain.setTime(time() / SECOND);
      const raw = Buffer.concat([Buffer.of(2), signBytes(payer, bytes), Buffer.from(signature, 'base64'), bytes]);
      const outcome = await chain.send(raw);
      if (!outcome.ok && outcome.old) return { sent: 'sign_again' };
      if (!outcome.ok) {
        const refused: Sent = { sent: 'refused', program: outcome.program, error: outcome.error };
        answers.set(signature, refused);
        return refused;
      }
      answers.set(signature, { sent: 'done' });
      const { call, about } = read.actions[0]!;
      const ride = isNeighbors(call) ? court.find(problems.entries(), about)!.ride.id : about;
      record(ride, time() / SECOND, raw, read.writes, outcome);
      try {
        read.actions.forEach(happened);
      } catch (error) {
        throw error instanceof RideError ? new Error(`the chain took what the rules refuse: ${read.actions.map((a) => a.call).join()} ${error.code}`) : error;
      }
      await drain();
      await compare(ride);
      return { sent: 'done' };
    }),
    async findDriver({ pickup, needs, keep }: Ask<'findDriver'>): Promise<DriverFound | null> {
      const before = CAST_DRIVERS.find((d) => driverKey(d) === keep);
      let cast = before && canTake(before, needs) ? before : undefined;
      if (!cast) {
        const last = world.entries.filter((e) => e.side === 'rider').at(-1)?.ride.driver?.id;
        const lastId = CAST_DRIVERS.find((d) => driverKey(d) === last)?.id ?? null;
        const chosen = chooseDriver(CAST_DRIVERS, needs, lastId, 'en', chance);
        cast = CAST_DRIVERS.find((d) => d.id === chosen?.id);
      }
      if (!cast) return null;
      const key = driverKey(cast);
      const same = cars.find((c) => c.key === key && c.at[0] === pickup.at[0] && c.at[1] === pickup.at[1]);
      if (same && before === cast) return same.found;
      const approach = await roads.toPickup(pickup.at);
      const result: DriverFound = { driver: key, person: infoOf(cast), approach, pickupMinutes: minutesUntilPickup(approach) };
      cars.unshift({ key, at: pickup.at, found: result });
      cars.splice(20);
      return result;
    },
    online: ({ on, at }: Ask<'online'>): Promise<null> => change(() => {
      desk.online = on;
      desk.at = at;
      desk.missed = 0;
    }),
    decline: ({ ride }: Ask<'decline'>): Promise<null> => change(() => {
      const entry = find(ride);
      if (entry?.side !== 'driver' || entry.ride.state !== 'searching') throw new TownError('not_now');
      perform(entry, { type: 'cancel', by: 'rider' });
      desk.missed = 0;
    }),
    tell: ({ id, ride, tell }: Ask<'tell'>): Promise<null> => exclusive(() => {
      if (heardOf.has(id)) return null;
      if (tell.what === 'trip') {
        if (!findMine(ride)) trips.set(ride, checkedTrip(tell.trip, ride, me, drivers.slice(0, CAST_DRIVERS.length)));
      } else {
        const entry = findMine(ride);
        if (!entry) throw new TownError('not_now');
        told(entry, tell);
      }
      heardOf.add(id);
      return null;
    }),
    async news({ after, wait }: Ask<'news'>): Promise<News> {
      if (wait && after >= n && !broken && !stopped) {
        await new Promise<void>((done) => {
          const wake = (): void => { clearTimeout(limit); waiters.delete(wake); done(); };
          const limit = setTimeout(wake, NEWS_WAIT);
          waiters.add(wake);
        });
      }
      if (broken || stopped) throw new TownError('broken');
      return {
        n, clock: clockNow(), changed: [...changedAt].filter(([key, at]) => at > after && key !== 'clock').map(([key]) => key), items: items.filter((i) => i.n > after),
      };
    },
    addDollars: ({ cents }: Ask<'addDollars'>): Promise<null> => exclusive(() => {
      if (!isCents(cents, MOST_AT_ONCE) || cents === 0) throw new TownError('not_now');
      queue(null, mintTo(payer.publicKey, mint, bank.publicKey, myKey, cents), bank);
      balances.set(me, balances.get(me)! + cents);
      return null;
    }),
    practice: ({ speed, nextTrip }: { speed?: Clock['speed']; nextTrip?: NextTrip }): Promise<null> => change(() => {
      if (speed) clock.speed = speed;
      if (nextTrip) world.nextTrip = nextTrip;
    }),
    async findCase(): Promise<Calls['findCase']['answer']> {
      let all = 0;
      for (const end = Date.now() + MOST_WAIT; ;) {
        const { waits, draws, ...found } = await exclusive(() => {
          if (!court.mayClaim(me)) throw new TownError('not_now');
          return problems.find();
        });
        all += draws;
        if (waits === undefined || Date.now() >= end) return { draws: all, ...found };
        await numbers.settled(waits, end - Date.now());
      }
    },
    async skip({ ride, tapped }: Ask<'skip'>): Promise<Skipped> {
      const told = (id: string | null): number => [...items, ...fresh.items].filter((i) => id === null || i.ride === id).length;
      let skipped: Skipped['skipped'] = 'done';
      let before: string | null = null; // from the first turn, because a number that arrives moves the town on by itself
      /** Only at the start of the first turn: here nothing can happen any more between the look and the skip. */
      const tooLate = (entry?: Entry, ...limits: number[]): boolean => {
        if (!tapped || before !== null) return false;
        if (justNow || tapped.after !== n || (entry && waitsForPhone(entry))) skipped = 'news';
        else if (limits.some((at) => at > tapped.at && at <= time())) skipped = 'over';
        return skipped !== 'done';
      };
      const goOn = async (): Promise<number | null> => {
        if (ride === null) {
          const at = problems.nextAt();
          if (at === null || tooLate()) return null;
          before ??= String(told(null));
          return jump(at, () => String(told(null)) !== before);
        }
        const entry = find(ride);
        const deadline = entry ? nextDeadline(entry.ride) : null;
        if (!entry || deadline === null) return null;
        const { ride: { state, arrivedAt }, side, leg } = entry;
        const mayLeaveAt = state === 'arrived' && side === 'driver' ? arrivedAt! + RULES.clocks.driverMayLeaveAfter * SECOND : 0;
        const droveUntil = side === 'driver' && leg?.done && (state === 'on_the_way' || state === 'in_trip') ? legEnd(leg) : 0;
        if (tooLate(entry, mayLeaveAt, droveUntil, passed.get(ride) ?? 0)) return null;
        // Anything told to the person counts too: when the driver has typed the digits, only the phone can go on.
        const news = (): string => `${newsOf(entry)}|${court.news(entry)}|${told(ride)}`;
        before ??= news();
        return jump(mayLeaveAt > time() ? mayLeaveAt : deadline, () => news() !== before, ride);
      };
      for (const end = Date.now() + MOST_WAIT; ;) {
        let waits: number | null = null;
        await change(async () => { waits = await goOn(); });
        if (waits === null || Date.now() >= end) return { skipped };
        await numbers.settled(waits, end - Date.now());
      }
    },
    /** Somebody still waits for the end of a ride here, or has promised to help decide one. */
    hasOpenRides: (): boolean => broken === null && (world.entries.some((e) => e.ride.settlement === null) || court.isNeeded(me)),
    stop(): void {
      stopped = true;
      clearTimeout(timer);
      for (const wake of [...waiters]) wake();
      chain.stop();
    },
  };
}

const isNeighbors = (call: Action['call']): call is 'claim_seat' | 'commit_vote' | 'open_vote' => call === 'claim_seat' || call === 'commit_vote' || call === 'open_vote';
const both = (say: (lang: 'en' | 'es') => string): Words => ({ en: say('en'), es: say('es') });
const driveOf = ({ startAt, driveMs, holdShare, holdMs, stopShare }: Leg) => ({ startAt, driveMs, holdShare, holdMs, stopShare });

function unitBytes(cents: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(cents) * UNITS_PER_CENT);
  return bytes;
}

/** Whatever would make somebody stop a skip and look. */
function newsOf(entry: Entry): string {
  const { ride, leg, numberRead } = entry;
  const said = Object.values(ride.problem?.statementAt ?? {}).join();
  return [stageOf(ride), entry.side === 'driver' && leg?.done, numberRead, ride.pinAttempts, ride.problem?.offers.length ?? 0, said].join('|');
}

/** A driver says yes only to terms that are his, at the price the fare table gives. */
function checkedTrip(trip: Trip, ride: string, me: string, drivers: Keypair[]): Trip {
  const { terms, route, approach } = trip;
  const price = quoteFare({ id: '', meters: terms.meters, seconds: terms.seconds }).totalCents;
  const fits = trip.ride === ride && terms.rider === me && drivers.some((k) => k.publicKey.toBase58() === terms.driver)
    && terms.fareCents === price && terms.meters === route.meters && terms.seconds === route.seconds
    && terms.pickupMinutes === minutesUntilPickup(approach) && Buffer.from(trip.salt, 'base64').length === 32;
  if (!fits) throw new TownError('not_now');
  return trip;
}
