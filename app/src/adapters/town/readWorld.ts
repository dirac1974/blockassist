import { onlyNotes } from '../sim/notes';
import { isNote } from '../sim/readWorld';
import { rideView } from './view';
import { forgetAway, forgetRiders } from './forget';
import { linesOf } from './lines';
import { reviewCase } from './cases';
import { NOTHING_DRAWN, freshPart, takeOut, type Entry, type Part, type SavedAccount, type World } from './world';

export interface Read {
  world: World;
  damaged: string[]; // what had to be left out, one text for each person, to be set aside
}

/**
 * Null for anything that is not a saved world: it must be possible to show every ride and every line in it. Each person's
 * part is checked by itself, as in practice mode, so damage to one takes nothing from the others.
 */
export function readWorld(text: string | null, realNow: number): Read | null {
  if (!text) return null;
  try {
    const world = JSON.parse(text) as World; // or anything else: what does not look like one throws, or is refused below
    const { stamp } = world;
    if (world.version !== 1 || typeof stamp.revision !== 'number' || typeof stamp.life !== 'string' || typeof stamp.by !== 'string' || !Array.isArray(world.accounts)) return null;
    return { world, damaged: leaveOut(world, realNow) };
  } catch {
    return null;
  }
}

/** Takes out what cannot be used. Its owner keeps the account and the key, and signs in again. */
function leaveOut(world: World, realNow: number): string[] {
  const damaged: string[] = [];
  const setAside = (what: object | null) => { damaged.push(JSON.stringify(what)); };
  world.accounts.filter((a) => !isAccount(a)).forEach(setAside);
  world.accounts = world.accounts.filter(isAccount);
  for (const account of world.accounts) {
    if (account.part === null || (account.id !== world.signedIn && isUsable(account.part, (part) => forgetAway(part, realNow)))) continue; // whoever is signed in has everything in the world itself
    setAside(account);
    account.part = null;
  }
  const owner = world.accounts.find((a) => a.id === world.signedIn);
  // Whoever is signed in asks the town first: the phone's clock may be wrong, and their ride still under way.
  if (!isUsable(world, (part) => forgetRiders(part, { time: part.time, wall: realNow, lost: false })) || (!owner && world.signedIn !== null)) {
    setAside({ ...owner, part: takeOut(world) });
    Object.assign(world, freshPart(), { signedIn: null });
  }
  return damaged;
}

const isAccount = (a: SavedAccount): boolean => typeof a === 'object' && a !== null && [a.id, a.contact, a.known, a.address].every((x) => typeof x === 'string') && typeof a.part === 'object';

/**
 * Earlier versions kept a safety report here and stopped the ride in this app only. The programs never knew, so the ride
 * now is what the chain says it is, with the time the chain gives it.
 */
function withoutHold(entry: Entry & { unsafeAt?: unknown; unsafeFrom?: unknown; endedHere?: unknown }): void {
  delete entry.unsafeAt;
  delete entry.unsafeFrom;
  delete entry.endedHere;
}

function isUsable(part: Part, forget: (part: Part) => void): boolean {
  try {
    const entries = [...part.entries, ...(part.request ? [part.request] : [])];
    for (const entry of entries) Object.assign(entry, { ...NOTHING_DRAWN(), ...entry }); // saved before there were neighbors here
    for (const entry of entries) withoutHold(entry);
    Object.assign(part, onlyNotes(part, isNote));
    part.cases ??= [];
    part.creditCents ??= 0;
    part.givenUp = Array.isArray(part.givenUp) ? part.givenUp.filter((id) => typeof id === 'string') : [];
    part.chosen = typeof part.chosen === 'object' && part.chosen !== null ? part.chosen : {};
    for (const entry of entries) rideView(entry, { offset: 0, lang: 'en', now: 0 });
    for (const one of part.cases) reviewCase(one, { offset: 0, lang: 'en', now: 0 }, '');
    linesOf(part);
    forget(part);
    return Number.isSafeInteger(part.after) && typeof part.desk.online === 'boolean' && Array.isArray(part.quotes) && typeof part.me === 'object';
  } catch {
    return false;
  }
}
