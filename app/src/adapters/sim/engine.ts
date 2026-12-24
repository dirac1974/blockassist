import { nextDeadline, step } from '@blockassist/core';
import type { Ride, RideEvent } from '@blockassist/core';
import { RideError, type Places } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { MOST_OPEN, nextStory, openCase, openCases, storyRoute } from './cases';
import { createChance } from './chance';
import { hoursBetween } from './community';
import { carryOut, plan } from './people';
import type { Script, Sim } from './sim';
import { createSaver, erase, eraseDrafts, readSaved, setAside, type KeyValueStorage, type WatchStorage } from './storage';
import { readWorld } from './readWorld';
import { testKeyOf } from '../wallet/standIn';
import { writeSettlement } from './ledger';
import { codeEndsAt, isOpen } from './codes';
import { hurry, legEnd, positionOf } from './travel';
import { offeredEntry, type Roads } from './trips';
import { activeEntry, freshWorld, isNewer, stageOf, trim, type Entry } from './world';

export const STORAGE_KEY = 'blockassist.practice';
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const LONGEST_NAP = MINUTE; // timers stop while a phone sleeps, so look at the clock again at least this often

export interface EngineInput {
  storage: KeyValueStorage;
  random: () => number;
  realNow: () => number;
  language: () => Lang;
  places: Places;
  roads: Roads;
  script: Script;
  watch?: WatchStorage;
  startClean: boolean; // the person chose to erase everything, whatever is saved
  forget?: () => void;
}

interface Due { at: number; run: () => void }

export type Engine = Awaited<ReturnType<typeof openEngine>>;

/**
 * Practice time and everything that happens in it. Each change goes through `change`: first the clock catches up and
 * every passed deadline and planned action is carried out in order, then the change is made, saved and announced.
 * Rejects with SavedDataUnreadable, and writes nothing, if there may be saved data that cannot be read.
 */
export async function openEngine(input: EngineInput) {
  const { storage, realNow, language, places, roads, script } = input;
  const chance = createChance(input.random);
  const listeners = new Set<() => void>();
  const tellAll = (): void => { for (const listener of [...listeners]) listener(); };
  const saver = createSaver(storage, STORAGE_KEY, tellAll);
  const tab = chance.code();
  if (input.startClean) await erase(storage, STORAGE_KEY);
  const saved = input.startClean ? null : await readSaved(storage, STORAGE_KEY);
  const known = readWorld(saved);
  if (saved && !known) await setAside(storage, STORAGE_KEY, saved);
  let world = known ?? freshWorld(realNow(), {
    // After erasing, higher than any count of changes can be, so that no other tab brings the old state back.
    revision: input.startClean ? Math.floor(realNow() / SECOND) : 0, by: tab, life: chance.code(),
  });
  let opened = false; // nothing is saved until the saved data has proved to work
  let shown = 0; // the latest time anybody was told
  let lastReal = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let looking = { offer: false, story: false };

  // --- Clock ---

  const rate = (): number => world.clock.speed * Math.max(1, ...world.entries.map((e) => (e.ride.stateDeadlineAt === null ? 1 : hurry(e))));

  /** If the phone's own clock was set back, practice time goes on from the latest time shown. */
  function wallClock(): number {
    const real = realNow();
    if (real < Math.max(lastReal, world.clock.realAt)) {
      world.clock.at = Math.max(world.clock.at, shown);
      world.clock.realAt = real;
    }
    lastReal = real;
    return real;
  }

  /** Never past something that is due but not done yet, so a screen cannot show a time that contradicts its ride. */
  function now(): number {
    const real = wallClock();
    const { at, realAt } = world.clock;
    const reach = at + (real - realAt) * rate();
    shown = Math.max(shown, at, Math.min(reach, upcoming()?.at ?? Infinity));
    return Math.floor(shown);
  }

  function upcoming(): Due | null {
    const due: Due[] = [];
    const { entries, desk, cases } = world;
    for (const entry of entries) {
      const deadline = nextDeadline(entry.ride);
      if (deadline === null) continue;
      // First in the list wins a tie: a deadline comes before anything planned for the same moment.
      due.push({ at: deadline, run: () => sim.perform(entry, { type: 'tick' }) });
      const { leg } = entry;
      if (leg && !leg.done) due.push({ at: legEnd(leg), run: () => { leg.done = true; } });
      for (const task of entry.tasks) due.push({ at: task.at, run: () => runTask(entry, task) });
    }
    if (desk.offerEndsAt !== null) due.push({ at: desk.offerEndsAt, run: () => { desk.missed += 1; dropOffer(); } });
    if (desk.offerAt !== null) due.push({ at: desk.offerAt, run: () => { desk.offerAt = null; void findOffer(); } });
    if (cases.nextAt !== null) due.push({ at: cases.nextAt, run: () => { cases.nextAt = null; void findCase(); } });
    return due.reduce<Due | null>((first, d) => (first && first.at <= d.at ? first : d), null);
  }

  function runTask(entry: Entry, task: Entry['tasks'][number]): void {
    entry.tasks = entry.tasks.filter((t) => t !== task);
    try {
      carryOut(sim, entry, task);
    } catch (error) {
      if (!(error instanceof RideError)) throw error; // a simulated person tried something the rules do not allow now
    }
  }

  /** Moves practice time up to the real moment. Returns whether anything happened. */
  function catchUp(): boolean {
    const { clock } = world;
    const real = wallClock();
    const expired = world.code !== null && !isOpen(world.code, real);
    if (expired) world.code = null; // and with it the full number or address
    for (let happened = expired; ; happened = true) {
      const speed = rate();
      const next = upcoming();
      const reach = clock.at + (real - clock.realAt) * speed;
      if (!next || next.at > reach) {
        clock.at = Math.max(reach, shown); // never earlier than a time somebody has seen
        clock.realAt = real;
        return happened;
      }
      if (next.at > clock.at) {
        clock.realAt = Math.min(real, clock.realAt + (next.at - clock.at) / speed);
        clock.at = next.at;
      }
      next.run();
    }
  }

  /** Goes straight to `target`, doing everything on the way, or stops earlier at the first news. */
  function jump(target: number, news: () => boolean): void {
    const { clock } = world;
    while (!news()) {
      const next = upcoming();
      if (!next || next.at > target) {
        clock.at = Math.max(clock.at, target);
        return;
      }
      clock.at = Math.max(clock.at, next.at);
      next.run();
    }
  }

  // --- Rides ---

  const sim: Sim = {
    world: () => world,
    time: () => Math.floor(world.clock.at),
    lang: language,
    chance,
    script,
    perform(entry, event) {
      const at = sim.time();
      if (event.type !== 'tick') put(entry, follow(entry.ride, { type: 'tick' }, at));
      put(entry, follow(entry.ride, event, at));
    },
    later(entry, what, fromSeconds, toSeconds, neighbor) {
      const at = sim.time() + chance.between(fromSeconds * SECOND, toSeconds * SECOND);
      const deadline = nextDeadline(entry.ride) ?? Infinity;
      // Strictly before the deadline: at that very moment the clock has already moved the ride on.
      entry.tasks.push({ at: Math.min(at, deadline - 1), do: what, ...(neighbor ? { neighbor } : {}) });
    },
  };

  function follow(ride: Ride, event: RideEvent, at: number): Ride {
    const result = step(ride, event, at);
    if (!result.ok) throw new RideError(result.error);
    return result.ride;
  }

  function put(entry: Entry, ride: Ride): void {
    if (ride === entry.ride) return;
    if (!entry.ride.settlement) writeSettlement(world.money, ride, entry.side);
    const stage = stageOf(entry.ride);
    const where = entry.side === 'driver' ? positionOf(entry, sim.time()) : null;
    entry.ride = ride;
    if (stageOf(ride) === stage) return;
    entry.tasks = [];
    if (where) world.desk.at = where.at; // my car is wherever I last drove it
    plan(sim, entry);
    if (ride.settlement) record(ride);
  }

  function record({ settlement, problem }: Ride): void {
    if (!settlement || !problem || problem.kind === 'lost_item') return;
    const { how, at, refundCents } = settlement;
    if (how !== 'agreed' && how !== 'conceded' && how !== 'panel' && how !== 'fallback') return;
    const fare = refundCents + settlement.driverCents;
    world.resolved.push({ how, hours: hoursBetween(problem.reportedAt, at), bps: settlement.refundBps ?? Math.round((refundCents / fare) * 10_000) });
  }

  // --- New rides to drive and new cases to review ---

  function dropOffer(): void {
    world.desk.offer = null;
    world.desk.offerEndsAt = null;
  }

  const mayDrive = (): boolean => world.desk.online && !activeEntry(world, 'driver') && !activeEntry(world, 'rider');
  const mayReview = (): boolean => !!world.me?.onboarded && openCases(world).length < MOST_OPEN;

  /** Plans whatever is missing. Runs after every change and on opening, so nothing depends on a timer that was lost. */
  function tidy(): void {
    const { desk, cases } = world;
    if (!mayDrive()) {
      dropOffer();
      desk.offerAt = null;
    } else if (!desk.offer && desk.offerAt === null && !looking.offer) {
      // Nobody seems to be looking at the screen: ask less and less often.
      const pause = desk.missed < 3 ? chance.between(5, 9) : Math.min(600, 30 * 2 ** (desk.missed - 3));
      desk.offerAt = sim.time() + pause * SECOND;
    }
    if (!mayReview()) cases.nextAt = null;
    else if (cases.nextAt === null && !looking.story) {
      cases.nextAt = sim.time() + (cases.told.length < MOST_OPEN ? 0 : chance.between(60, 180) * SECOND);
    }
    world.entries = world.entries.filter((e) => !(e.file?.mine === 'gone' && e.ride.stateDeadlineAt === null));
    trim(world);
  }

  async function findOffer(): Promise<void> {
    const mine = looking;
    mine.offer = true;
    const request = await roads.request(world.desk.at).catch(() => null);
    mine.offer = false;
    if (stopped || mine !== looking) return;
    change(() => {
      const { desk } = world;
      if (!request || !mayDrive() || desk.offer) return;
      desk.offer = offeredEntry(world, chance, sim.time(), request);
      // At a higher speed the same seconds pass faster, so the offer stays longer, but never past the ride's own end.
      const open = Math.max(60, 20 * world.clock.speed) * SECOND;
      desk.offerEndsAt = Math.min(sim.time() + open, desk.offer.ride.stateDeadlineAt! - SECOND);
    });
  }

  async function findCase(): Promise<void> {
    const mine = looking;
    mine.story = true;
    const story = nextStory(world);
    const trip = await storyRoute(story, places, roads, chance.code()).catch(() => null);
    mine.story = false;
    if (stopped || mine !== looking) return;
    change(() => {
      if (!mayReview()) return;
      const entry = trip && openCase(sim, story, trip);
      if (entry) {
        world.entries.push(entry);
        world.cases.told = [...world.cases.told, story.id].slice(-50);
      } else {
        world.cases.nextAt = sim.time() + 6 * 60 * MINUTE; // too few neighbors are free just now
      }
    });
  }

  // --- Changes ---

  function change<T>(work: () => T): T {
    try {
      catchUp();
      return work();
    } finally {
      tidy();
      publish();
    }
  }

  function publish(): void {
    if (stopped || !opened) return;
    world.stamp = { ...world.stamp, revision: world.stamp.revision + 1, by: tab };
    saver.save(JSON.stringify(world));
    announce();
  }

  function announce(): void {
    arm();
    tellAll();
  }

  function arm(): void {
    clearTimeout(timer);
    const next = upcoming();
    if (stopped || (!next && !world.code)) return;
    const passed = wallClock() - world.clock.realAt;
    const wait = next ? Math.ceil((next.at - world.clock.at) / rate() - passed) : LONGEST_NAP;
    const codeEnds = world.code ? codeEndsAt(world.code) - realNow() : LONGEST_NAP;
    timer = setTimeout(wake, Math.min(LONGEST_NAP, Math.max(0, Math.min(wait, codeEnds))));
  }

  function wake(): void {
    if (!catchUp()) return arm();
    tidy();
    publish();
  }

  /**
   * Another tab has saved. The newer state wins in both tabs; with two changes at the same moment, one of them is
   * lost, but both tabs and the storage end up with the same one.
   */
  function adopt(text: string | null): void {
    const other = readWorld(text);
    if (stopped || !other) return;
    if (isNewer(world.stamp, other.stamp)) return saver.save(JSON.stringify(world));
    if (!isNewer(other.stamp, world.stamp)) return;
    const startedOver = other.stamp.life !== world.stamp.life;
    const left = world.signedIn !== null && other.signedIn !== world.signedIn;
    if (startedOver || other.signedIn !== world.signedIn) shown = 0;
    world = other;
    looking = { offer: false, story: false };
    announce();
    if (startedOver || left) input.forget?.();
  }

  /** For work that puts another person's part in place, or an empty one. Everybody hears of it once, when all of it is there. */
  function changePerson<T>(work: () => T): T {
    const before = world.signedIn;
    const result = change(() => {
      const done = work();
      shown = 0;
      looking = { offer: false, story: false }; // answers to earlier questions are for somebody else
      world.stamp = { ...world.stamp, revision: world.stamp.revision + 1000 }; // wins over whatever another tab does at this moment
      catchUp();
      return done;
    });
    if (before !== null) input.forget?.();
    return result;
  }

  function startOver(): void {
    // Far ahead, also of `changePerson`, so that no tab with the old state can bring it back.
    world = freshWorld(realNow(), { revision: world.stamp.revision + 1_000_000, by: tab, life: chance.code() });
    shown = 0;
    looking = { offer: false, story: false }; // answers to earlier questions are for a world that is gone
  }

  // Saved data can be damaged in ways its shape does not show. Then a clean start is better than an app that cannot open.
  try {
    change(() => {});
  } catch {
    startOver();
    if (saved) await setAside(storage, STORAGE_KEY, saved);
  }
  opened = true;
  change(() => {});
  if (input.startClean) input.forget?.();

  const unwatch = input.watch?.(STORAGE_KEY, adopt);

  return {
    sim,
    /** The first stage of a ride that has just been added. */
    begin: (entry: Entry): void => plan(sim, entry),
    now,
    change,
    jump,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    changePerson,
    /** Lets a slow answer be recognized that was asked for before `startOver`, or for somebody else. */
    era: (): string => `${world.stamp.life}/${world.signedIn ?? ''}`,
    eraseDrafts: (): Promise<void> => eraseDrafts(storage, STORAGE_KEY),
    dropOffer,
    async reset(): Promise<void> {
      clearTimeout(timer);
      const keys = world.accounts.map((a) => testKeyOf(a.id));
      startOver();
      await saver.clear(keys);
      publish();
      input.forget?.();
    },
    stop(): void {
      stopped = true;
      unwatch?.();
      clearTimeout(timer);
      listeners.clear();
    },
    saved: (): Promise<void> => saver.settled(),
    notSaved: saver.failing,
  };
}
