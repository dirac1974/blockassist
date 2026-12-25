import { dropOffer } from './forget';
import { START_CENTS, writeLine } from './ledger';
import { takeOffHolds } from './oldHolds';
import { freshPart, practiceTime, type Part, type SavedAccount, type World } from './world';

export const takeOut = ({ clock, serial, nextTrip, me, quotes, entries, desk, cases, resolved, money, notes, notesGone }: World): Part =>
  ({ clock, serial, nextTrip, me, quotes, entries, desk, cases, resolved, money, notes, notesGone });

/** Puts away what belongs to whoever is signed in. For them it is as if the app were closed until they come back. */
export function putAway(world: World, realNow: number): void {
  const account = world.accounts.find((a) => a.id === world.signedIn);
  if (account) {
    world.desk.online = false;
    dropOffer(world.desk);
    account.part = takeOut(world);
    world.last = account.id;
  }
  Object.assign(world, freshPart(realNow));
  world.signedIn = null;
  world.code = null;
}

/** The first account on a phone takes over what was done there before accounts existed. That happens once. */
export function bringBack(world: World, { id, contact, known, address }: Pick<SavedAccount, 'id' | 'contact' | 'known' | 'address'>, realNow: number): { isNew: boolean } {
  putAway(world, realNow);
  const before = world.accounts.find((a) => a.id === id);
  const kept = before ? before.part : world.unclaimed;
  const part = kept ?? freshPart(realNow);
  if (!kept) writeLine(part.money, 'added', START_CENTS, realNow);
  if (world.unclaimed) world.last = id; // it was theirs all along
  world.unclaimed = null;
  const newKey = before && (before.newKey || before.address !== address);
  world.accounts = [...world.accounts.filter((a) => a !== before), { id, contact, known, address, ...(newKey ? { newKey } : {}), part: null }];
  world.signedIn = id;
  Object.assign(world, part, takeOffHolds(part, practiceTime(part, realNow)));
  return { isNew: !kept };
}

/** What was done before accounts existed waits for the first person who signs in. */
export function leaveUnclaimed(world: World): void {
  if (world.me) world.unclaimed = takeOut(world);
  Object.assign(world, freshPart(world.clock.realAt));
}

/** Everything kept about one person, or what waits for the first one, as text. */
export function copyOf(world: World, id: string | null): string {
  const account = world.accounts.find((a) => a.id === id);
  return JSON.stringify({ ...account, part: !account ? world.unclaimed : id === world.signedIn ? takeOut(world) : account.part });
}

/** For data the app cannot go on with. The account stays, with its number, and starts with nothing at the next sign-in. */
export function losePart(world: World, id: string | null, realNow: number): void {
  const account = world.accounts.find((a) => a.id === id);
  if (!account) world.unclaimed = null;
  else if (id !== world.signedIn) account.part = null;
  else Object.assign(world, freshPart(realNow), { signedIn: null });
}
