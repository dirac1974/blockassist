import { RULES } from '@blockassist/core';
import { forgetRider, isAnswered } from './forget';
import { goesOnFrom } from './genuine';
import { chainRide } from './view';
import { isUnsent, type Case, type Choice, type Entry, type Part, type World } from './world';

// Two tabs know the same people. If both save at the same moment, the state with more changes wins, and the other one is
// joined to it here. The tables below say for every field which tab wins and why, and they are what is run: a new field
// does not compile before somebody has decided about it.
//
// Joining only adds, or takes out what one of the two knows to be over. So joining the same two again changes nothing, and
// two tabs come to an end. Not here: the language and the answers to cases are saved under keys of their own (the answers:
// ballots.ts), and a report that is half written stays in its own tab.

type Rule<T, K extends keyof T, More> = (newer: T, older: T, key: K, more: More) => T[K];
type Table<T, More = null> = { [K in keyof T]-?: Rule<T, K, More> };

/** Gives back `newer` itself if there is nothing to add. */
function join<T extends object, More>(table: Table<T, More>, newer: T, older: T, more: More): T {
  const changed: Partial<T> = {};
  for (const key of Object.keys(table) as (keyof T)[]) {
    const value = table[key](newer, older, key, more);
    if (value !== newer[key]) changed[key] = value;
  }
  return Object.keys(changed).length > 0 ? { ...newer, ...changed } : newer;
}

// --- Rules for more than one field ---

/** The tab that has saved more often. */
const newer = <T, K extends keyof T>(mine: T, _older: T, key: K): T[K] => mine[key];
/** Something that is never taken back: whoever knows it is right. */
const once = <T, K extends keyof T>(mine: T, older: T, key: K): T[K] => mine[key] || older[key] || mine[key];
const known = <T, K extends keyof T>(mine: T, older: T, key: K): T[K] => mine[key] ?? older[key] ?? mine[key];
/** Whoever has read the ride at a later step on the chain. These belong together. */
const further = <T extends Entry | Case, K extends keyof T>(mine: T, older: T, key: K): T[K] => (isFurther(older, mine) ? older : mine)[key];
/** What the person has set last, in whichever tab. */
const chosen = <K extends Choice>(mine: Part, older: Part, key: K): Part[K] => ((older.chosen[key] ?? 0) > (mine.chosen[key] ?? 0) ? older : mine)[key];
const all = <T>(mine: T[], theirs: T[], same: (a: T, b: T) => boolean): T[] => {
  const more = theirs.filter((t) => !mine.some((m) => same(m, t)));
  return more.length > 0 ? [...mine, ...more] : mine;
};

/** Whether `one` knows a step of this ride that `other` does not know. Not if they contradict each other: then neither is. */
export function isFurther(one: Pick<Entry, 'account'>, other: Pick<Entry, 'account'> | undefined): boolean {
  if (!one.account || one.account === other?.account) return false;
  if (!other?.account) return true;
  const [its, before] = [chainRide(one)!, chainRide(other)!];
  return goesOnFrom(before, its) && !goesOnFrom(its, before);
}

// --- One ride ---

type Decision = Pick<Entry, 'intent' | 'tells' | 'ended'>;

const ENTRY: Table<Entry, Decision> = {
  // The same in both, from the moment the ride is known. What one tab has erased, the other erases too: see joinEntry.
  id: newer, rideId: newer, side: newer, terms: newer, salt: newer, route: newer, approach: newer, quote: newer, rider: newer, driver: newer, number: newer, forgotten: newer,
  // Read from the chain.
  account: further, heldCents: further, announced: further, panels: further, readAt: further,
  // From the news. The newer tab has heard it, or asks for it again, because `after` is its own too.
  drive: newer, heard: newer, heardN: newer, checked: newer, wrongDigits: newer,
  answeredN: newer, // counted together with wrongDigits. The town takes the same answer only once
  numbers: (mine, older) => joinNumbers(mine, older), // final
  noDraw: known, // final
  // The person's own.
  intent: (_mine, _older, _key, decision) => decision.intent, // a decision that is over does not begin again
  tells: (_mine, _older, _key, decision) => decision.tells, // go with it
  ended: (_mine, _older, _key, decision) => decision.ended, // the later one
  report: (mine, older, _key, decision) => mine.report ?? (reportStands(older, decision) ? older.report : mine.report), // the town does not tell it back
  said: (mine, older, _key, decision) => (older.report && !reportStands(older, decision) ? mine.said : joinSaid(mine, older)), // nor the person's own words
  sent: once, saidYes: once, seen: once,
  stoppedAt: known, // measured once, when the trip ends
  // About the clock on the wall, which is the same for both. Each tab finds out by itself.
  heardAt: newer, setBack: newer,
};

function joinEntry(mine: Entry, older: Entry): Entry {
  const joined = join(ENTRY, mine, older, decisionOf(mine, older));
  if (!older.forgotten || joined.forgotten) return joined;
  const copy = { ...joined };
  forgetRider(copy, false); // the rest goes with the next save, if nothing about the fare is open any more
  return copy;
}

function decisionOf(mine: Entry, older: Entry): Decision {
  const [ended, its] = [mine.ended ?? -Infinity, older.ended ?? -Infinity];
  const decision: Decision = { intent: mine.intent, tells: mine.tells, ended: its > ended ? older.ended : mine.ended };
  if (mine.intent && its > ended && mine.intent.decidedAt <= its) decision.intent = null;
  if (!decision.intent && older.intent && older.intent.decidedAt > Math.max(ended, its)) return { ...decision, intent: older.intent, tells: older.tells };
  return decision;
}

/** A problem about money that did not get through is taken back by the tab that has tried, and must not return from the other one. */
const reportStands = (older: Entry, { intent }: Decision): boolean => older.report !== null && older.report !== undefined
  && (older.report.askedCents === null || (intent !== null && intent === older.intent) || (chainRide(older)?.disputedAt ?? null) !== null);

function joinSaid(mine: Entry, older: Entry): Entry['said'] {
  const said = all(mine.said, older.said?.filter((s) => s.by === older.side) ?? [], (a, b) => a.by === b.by && a.at === b.at);
  return said === mine.said ? said : [...said].sort((a, b) => a.at - b.at);
}

function joinNumbers<T extends Entry | Case>(mine: T, older: T): T['numbers'] {
  const both = { ...older.numbers, ...mine.numbers };
  return Object.keys(both).length > Object.keys(mine.numbers ?? {}).length ? both : mine.numbers;
}

// --- One case of two other people ---

const CASE: Table<Case> = {
  id: newer,
  round: newer, file: newer, // from the news, as above
  account: further, announced: further, panels: further,
  numbers: (mine, older) => joinNumbers(mine, older), noDraw: known,
  ballot: known, // only a copy. The answer that counts is under its own key
  left: (mine, older) => (mine.left || older.left) && !(mine.ballot ?? older.ballot), // stepping aside is final, but an answer with a seat counts
  closed: once, tooEarly: once,
};

// --- One person ---

const PART: Table<Part, { money: Part }> = {
  me: chosen, desk: chosen, nextTrip: chosen,
  chosen: (mine, older) => {
    const later = (Object.keys(older.chosen) as Choice[]).filter((key) => older.chosen[key]! > (mine.chosen[key] ?? 0));
    return later.length > 0 ? { ...mine.chosen, ...Object.fromEntries(later.map((key) => [key, older.chosen[key]])) } : mine.chosen;
  },
  town: known, // the same town, or one of them has not joined yet
  leaving: newer, // nothing is lost: the page asks again
  time: newer, // every tab reads the clock of the town by itself
  after: newer, // goes with what the newer one has heard
  // No ride is ever lost. A booking that was given up goes, but only if neither of the two has sent it: so they are joined first.
  entries: (mine, older) => joinEach(mine.entries, older.entries, joinEntry, () => true, (e) => !(isUnsent(e) && isGivenUp(mine, older, e.id))),
  // Those without an answer come with the news again. Old ones that were taken out stay out.
  cases: (mine, older) => joinEach(mine.cases, older.cases, (a, b) => join(CASE, a, b, null), (c) => c.ballot !== null, (c) => !isGivenUp(mine, older, c.id)),
  // An offer that was answered, taken back or left does not return, and nobody has one who is not online.
  request: (mine, older) => {
    const both = { entries: [...mine.entries, ...older.entries], givenUp: [...mine.givenUp, ...older.givenUp] };
    return chosen(mine, older, 'desk').online ? [mine.request, older.request].find((r) => r && !isAnswered(both, r.id)) ?? null : null;
  },
  givenUp: (mine, older) => all(mine.givenUp, older.givenUp, (a, b) => a === b),
  quotes: newer, // only the tab that shows a price needs it, and keeps its own: see adopt
  // Go with the rides they were read with, and are read again wherever two tabs differ: see noteBehind.
  freeCents: (_mine, _older, key, { money }) => money[key], added: (_mine, _older, key, { money }) => money[key],
  creditCents: (mine, older) => { // for every answer that only the older one had counted
    const more = older.cases.filter((c) => c.ballot && !mine.givenUp.includes(c.id) && !mine.cases.some((m) => m.id === c.id && m.ballot)).length;
    return more > 0 ? mine.creditCents + more * RULES.panel.reviewerCreditCents : mine.creditCents;
  },
  notes: newer, notesGone: newer, // joined already, in both modes alike: joinNotes in sim/notes.ts
};

const isGivenUp = (mine: Part, older: Part, id: string): boolean => mine.givenUp.includes(id) || older.givenUp.includes(id);

/** `mayCome`: of those that only the older one has. `stays`: of all, once they are joined. Gives back `mine` itself if nothing has changed. */
function joinEach<T extends { id: string }>(mine: T[], older: T[], both: (mine: T, older: T) => T, mayCome: (one: T) => boolean, stays: (one: T) => boolean): T[] {
  const joined = mine.map((one) => { const its = older.find((o) => o.id === one.id); return its ? both(one, its) : one; });
  const found = [...joined, ...older.filter((o) => !mine.some((m) => m.id === o.id) && mayCome(o))].filter(stays);
  return found.length === mine.length && found.every((one, i) => one === mine[i]) ? mine : found;
}

/** What belonged to a town that is gone stays gone. */
function joinPart<T extends Part>(mine: T, older: Part): T {
  if (mine.town && older.town && mine.town.number !== older.town.number) return mine;
  const knowsMore = (one: Part, other: Part): boolean => one.entries.some((e) => isFurther(e, other.entries.find((o) => o.id === e.id)));
  const joined = join<Part, { money: Part }>(PART, mine, older, { money: knowsMore(older, mine) && !knowsMore(mine, older) ? older : mine });
  return joined as T;
}

// --- Everything ---

/** Nobody who is signed out is online, whatever they had chosen in the other tab. An offer goes with the next save: see forgetAway. */
const away = (part: Part): Part => (part.desk.online ? { ...part, desk: { ...part.desk, online: false } } : part);

const WORLD: Table<Omit<World, keyof Part>> = {
  version: newer, stamp: newer,
  // Signing in or out counts for a thousand changes, so the last one wins. An account that only the older one knows was
  // made in this very moment: nothing belongs to it yet, and its person signs in again.
  signedIn: newer, last: newer, code: newer, waits: newer,
  accounts: (mine, older) => {
    const parts = mine.accounts.map((account) => {
      const its = account.part && partOf(older as World, account.id, account.address);
      const part = its ? away(joinPart(account.part!, its)) : account.part;
      return part === account.part ? account : { ...account, part };
    });
    return parts.every((account, i) => account === mine.accounts[i]) ? mine.accounts : parts;
  },
};

/** What this copy knows of one person, signed in or not. A person with another key begins anew. */
function partOf(world: World, id: string | null, address: string | undefined): Part | null {
  const account = world.accounts.find((a) => a.id === id);
  return account && account.address === address ? (world.signedIn === id ? world : account.part) : null;
}

/** The newer state with whatever only the older one knows. `mine` itself if that is nothing. After starting over nothing old counts. */
export function merged(mine: World, older: World): World {
  if (mine.stamp.life !== older.stamp.life) return mine;
  const world = join(WORLD, mine, older, null) as World;
  const its = partOf(older, mine.signedIn, mine.accounts.find((a) => a.id === mine.signedIn)?.address);
  return its ? joinPart(world, its) : world;
}
