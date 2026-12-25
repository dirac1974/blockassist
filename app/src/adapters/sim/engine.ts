import { nextDeadline, step } from '@blockassist/core';
import type { Ride, RideEvent } from '@blockassist/core';
import { RideError, type Places } from '../../ports';
import type { Lang } from '../../i18n/dictionary';
import { MOST_OPEN, UNANSWERED, isWaiting, nextStory, openCase, openCases, storyRoute } from './cases';
import { createChance } from './chance';
import { hoursBetween } from './community';
import { carryOut, plan } from './people';
import type { Script, Sim } from './sim';
import { cleanCopies, createSaver, erase, eraseDrafts, readSaved, setAside, type KeyValueStorage, type WatchStorage } from './storage';
import { readWorld } from './readWorld';
import { copyOf, losePart } from './accounts';
import { joinNotes } from './notes';
import { damagedKeyOf, testKeyOf } from '../wallet/standIn';
import { writeSettlement } from './ledger';
import { forgetOld, forgetsAt } from './codes';
import { dropOffer, forgetAway, forgetRider, isForgotten, parked, willForget } from './forget';
import { hurry, legEnd, positionOf } from './travel';
import { offeredEntry, type Roads } from './trips';
import { activeEntry, freshWorld, isNewer, stageOf, trim, type Entry, type Part, type World } from './world';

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

/** What was kept for somebody has the right shape, but the app cannot go on with it. Nothing has changed. */
export class PartUnusable extends Error {
  constructor(cause: unknown) { super('Saved rides could not be used', { cause }); }
}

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
  const known = readWorld(saved, realNow());
  const damaged = known?.damaged ?? (saved ? [saved] : []);
  if (damaged.length > 0) await setAside(storage, STORAGE_KEY, ...damaged);
  else await cleanCopies(storage, STORAGE_KEY);
  let world = known?.world ?? freshWorld(realNow(), {
    // What another tab still has cannot be read here, so its count of changes is unknown. The later start wins.
    ...(input.startClean ? { since: realNow() } : {}), revision: 0, by: tab, life: chance.code(),
  });
  let opened = false; // nothing is saved until the saved data has proved to work
  let shown = 0; // the latest time anybody was told
  let lastReal = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let looking = { offer: false, story: false };

  /** What is kept for everybody who is not signed in. */
  const away = (): Part[] => [...world.accounts.map((a) => a.part), world.unclaimed].filter((part) => part !== null);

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
    if (desk.offerEndsAt !== null) due.push({ at: desk.offerEndsAt, run: () => { desk.missed += 1; dropOffer(desk); } });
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
    const forgotten = [forgetOld(world, real), ...away().map((part) => forgetAway(part, real, true))].includes(true);
    for (let happened = forgotten; ; happened = true) {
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
    if (isForgotten(entry)) {
      forgetRider(entry);
      world.desk.at = parked(world.desk.at);
    }
  }

  function record({ settlement, problem }: Ride): void {
    if (!settlement || !problem || problem.kind === 'lost_item') return;
    const { how, at, refundCents } = settlement;
    if (how !== 'agreed' && how !== 'conceded' && how !== 'panel' && how !== 'fallback') return;
    const fare = refundCents + settlement.driverCents;
    world.resolved.push({ how, hours: hoursBetween(problem.reportedAt, at), bps: settlement.refundBps ?? Math.round((refundCents / fare) * 10_000) });
  }

  // --- New rides to drive and new cases to review ---

  const mayDrive = (): boolean => world.desk.online && !activeEntry(world, 'driver') && !activeEntry(world, 'rider');
  const mayReview = (): boolean => {
    const open = openCases(world);
    return !!world.me?.onboarded && open.length < MOST_OPEN && open.filter(isWaiting).length < UNANSWERED;
  };

  /** Plans whatever is missing. Runs after every change and on opening, so nothing depends on a timer that was lost. */
  function tidy(): void {
    const { desk, cases } = world;
    if (!mayDrive()) {
      dropOffer(desk);
      desk.offerAt = null;
    } else if (!desk.offer && desk.offerAt === null && !looking.offer) {
      // Nobody seems to be looking at the screen: ask less and less often.
      const pause = desk.missed < 3 ? chance.between(5, 9) : Math.min(600, 30 * 2 ** (desk.missed - 3));
      desk.offerAt = sim.time() + pause * SECOND;
    }
    if (!mayReview()) cases.nextAt = null;
    else if (cases.nextAt === null && !looking.story) {
      cases.nextAt = sim.time() + (cases.told.length < UNANSWERED ? 0 : chance.between(60, 180) * SECOND);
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
    const forgets = forgetsAt(world);
    if (stopped || (!next && forgets === Infinity && !away().some(willForget))) return;
    const passed = wallClock() - world.clock.realAt;
    const wait = next ? Math.ceil((next.at - world.clock.at) / rate() - passed) : LONGEST_NAP;
    timer = setTimeout(wake, Math.min(LONGEST_NAP, Math.max(0, Math.min(wait, forgets - realNow()))));
  }

  function wake(): void {
    if (!catchUp()) return arm();
    tidy();
    publish();
  }

  /**
   * Another tab has saved. The newer state wins in both tabs; with two changes at the same moment, one of them is
   * lost, but both tabs and the storage end up with the same one. Only notes are never lost, nor deleted ones back.
   */
  function adopt(text: string | null): void {
    const read = readWorld(text, realNow());
    if (stopped || !read || read.damaged.length > 0) return;
    const other = read.world;
    if (isNewer(world.stamp, other.stamp)) return joinNotes(world, other) ? publish() : saver.save(JSON.stringify(world));
    if (!isNewer(other.stamp, world.stamp)) return;
    const joined = joinNotes(other, world);
    const startedOver = other.stamp.life !== world.stamp.life;
    const left = world.signedIn !== null && other.signedIn !== world.signedIn;
    if (startedOver || other.signedIn !== world.signedIn) shown = 0;
    // Both tabs made an account for the same new person at the same moment. This tab's is gone, and nothing else knows its key.
    for (const { id } of world.accounts) if (!other.accounts.some((a) => a.id === id)) void storage.removeItem(testKeyOf(id)).catch(() => {});
    world = other;
    looking = { offer: false, story: false };
    if (joined) publish();
    else announce();
    if (startedOver || left) input.forget?.();
    void lookAgain(text);
  }

  /** This tab may have saved its older state on top before it heard of `text`, and the other one may be closed by now. */
  async function lookAgain(text: string | null): Promise<void> {
    await saver.settled();
    const there = await storage.getItem(STORAGE_KEY).catch(() => text);
    if (there !== text) adopt(there);
  }

  /**
   * For work that puts another person's part in place, or an empty one. Everybody hears of it once, when all of it is
   * there. Throws PartUnusable, and leaves everything as it was, if that part cannot be used.
   */
  function changePerson<T>(work: () => T): T {
    catchUp();
    const before = world.signedIn;
    const kept = { text: JSON.stringify(world), shown, looking };
    let result: T;
    try {
      result = work();
      shown = 0;
      looking = { offer: false, story: false }; // answers to earlier questions are for somebody else
      world.stamp = { ...world.stamp, revision: world.stamp.revision + 1000 }; // wins over whatever another tab does at this moment
      catchUp();
      tidy();
    } catch (error) {
      world = JSON.parse(kept.text) as World;
      ({ shown, looking } = kept);
      throw new PartUnusable(error);
    }
    publish();
    if (before !== null) input.forget?.();
    return result;
  }

  /** Sets aside what cannot be used of one person, or of whoever was here before there were accounts. Only then it goes. */
  async function giveUp(id: string | null): Promise<void> {
    await setAside(storage, STORAGE_KEY, copyOf(world, id));
    change(() => losePart(world, id, realNow()));
  }

  function startOver(): void {
    world = freshWorld(realNow(), { since: Math.max((world.stamp.since ?? 0) + 1, realNow()), revision: 0, by: tab, life: chance.code() });
    shown = 0;
    looking = { offer: false, story: false }; // answers to earlier questions are for a world that is gone
  }

  // Saved data can be damaged in ways its shape does not show. Only the part of whoever is signed in has been at work.
  try {
    change(() => {});
  } catch (error) {
    const asSaved = readWorld(saved, realNow());
    if (!asSaved?.world.signedIn) throw error;
    world = asSaved.world;
    shown = 0;
    await setAside(storage, STORAGE_KEY, copyOf(world, world.signedIn));
    losePart(world, world.signedIn, realNow());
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
    giveUp,
    /** Lets a slow answer be recognized that was asked for before `startOver`, or for somebody else. */
    era: (): string => `${world.stamp.life}/${world.signedIn ?? ''}`,
    eraseDrafts: (): Promise<void> => eraseDrafts(storage, STORAGE_KEY),
    dropOffer: (): void => dropOffer(world.desk),
    async reset(): Promise<void> {
      clearTimeout(timer);
      const keys = world.accounts.flatMap((a) => [testKeyOf(a.id), damagedKeyOf(a.id)]);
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
