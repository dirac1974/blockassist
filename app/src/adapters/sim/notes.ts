import type { Ride, Role } from '@blockassist/core';
import { RideError, type SafetyNote, type SafetyNotes } from '../../ports';
import { onlyArea } from './forget';

/**
 * The facts a person may want for the police. They stay in that person's part of the saved data and touch no ride.
 * A driver's note holds nothing that forget.ts erases after the ride: not who rode, and of the places only the area.
 * It says so itself, so nobody counts on it. Null while there is no car.
 */
export function noteOf(ride: Ride, side: Role, at: number, id: string): SafetyNote | null {
  const { driver, pickup, dropoff, startedAt, endedAt } = ride;
  if (!driver) return null;
  const { colorName, make, model, plate } = driver.car;
  const facts = { id, side, at, startedAt, endedAt, car: { colorName, make, model, plate } };
  return side === 'rider'
    ? { ...facts, driver: driver.firstName, pickup, dropoff }
    : { ...facts, driver: null, pickup: onlyArea(pickup), dropoff: null };
}

export interface Noted {
  notes: SafetyNote[]; // oldest first. No ride, and nobody else, knows of them
  notesGone: string[]; // the ids of those that were deleted, and nothing else about them, so that no other tab brings one back
}

/** For what was saved, by whatever version. */
export function onlyNotes({ notes, notesGone }: Partial<Noted>, isNote: (x: unknown) => boolean): Noted {
  return { notes: Array.isArray(notes) ? notes.filter(isNote) : [], notesGone: Array.isArray(notesGone) ? notesGone.filter((id) => typeof id === 'string') : [] };
}

type Phone = Noted & { signedIn: string | null; accounts: { id: string; part: Noted | null }[] };

/**
 * Of two tabs that save at the same moment one wins. Whatever else that costs, a note that somebody was told is kept
 * must stay, and a deleted one must not come back. Puts into `into` what only `from` knows, for each person that `into`
 * knows: after starting over that is nobody. Returns whether it was anything.
 */
export function joinNotes(into: Phone, from: Phone): boolean {
  const of = (world: Phone, id: string): Noted | null => (world.signedIn === id ? world : world.accounts.find((a) => a.id === id)?.part ?? null);
  let more = false;
  for (const { id } of into.accounts) {
    const [mine, theirs] = [of(into, id), of(from, id)];
    if (!mine || !theirs) continue;
    const gone = theirs.notesGone.filter((g) => !mine.notesGone.includes(g));
    const notes = theirs.notes.filter((n) => !mine.notes.some((m) => m.id === n.id) && !mine.notesGone.includes(n.id));
    if (gone.length + notes.length === 0) continue;
    mine.notesGone = [...mine.notesGone, ...gone];
    mine.notes = [...mine.notes, ...notes].filter((n) => !gone.includes(n.id)).sort((a, b) => a.at - b.at);
    more = true;
  }
  return more;
}

/** What both adapters keep the notes with. */
interface Keeper {
  noted(): Noted;
  change<T>(work: () => T): T;
  ride(id: string): { ride: Ride; side: Role } | null;
  now(): number; // as on the screen
  newId(): string;
  subscribe: SafetyNotes['subscribe'];
}

/** Nothing here asks a server or tells anybody anything. */
export const createNotes = ({ noted, change, ride, now, newId, subscribe }: Keeper): SafetyNotes => ({
  list: () => [...noted().notes].reverse(),
  async keep(rideId) {
    return change(() => {
      const mine = ride(rideId);
      const note = mine && noteOf(mine.ride, mine.side, now(), newId());
      if (!note) throw new RideError('not_found');
      noted().notes.push(note);
      return note.id;
    });
  },
  async remove(id) {
    change(() => {
      const mine = noted();
      if (!mine.notes.some((n) => n.id === id)) return;
      mine.notes = mine.notes.filter((n) => n.id !== id);
      mine.notesGone.push(id);
    });
  },
  subscribe,
});
