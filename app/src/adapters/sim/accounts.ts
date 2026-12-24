import { START_CENTS, writeLine } from './ledger';
import { freshPart, type Part, type SavedAccount, type World } from './world';

const takeOut = ({ clock, serial, nextTrip, me, quotes, entries, desk, cases, resolved, money }: World): Part =>
  ({ clock, serial, nextTrip, me, quotes, entries, desk, cases, resolved, money });

/** Puts away what belongs to whoever is signed in. For them it is as if the app were closed until they come back. */
export function putAway(world: World, realNow: number): void {
  const account = world.accounts.find((a) => a.id === world.signedIn);
  if (account) {
    world.desk.online = false;
    account.part = takeOut(world);
  }
  Object.assign(world, freshPart(realNow));
  world.signedIn = null;
  world.code = null;
}

/** The first account on a phone takes over what was done there before accounts existed. That happens once. */
export function bringBack(world: World, { id, contact, known, address }: Omit<SavedAccount, 'part'>, realNow: number): { isNew: boolean } {
  putAway(world, realNow);
  const before = world.accounts.find((a) => a.id === id);
  const kept = before ? before.part : world.unclaimed;
  const part = kept ?? freshPart(realNow);
  if (!kept) writeLine(part.money, 'added', START_CENTS, realNow);
  world.unclaimed = null;
  world.accounts = [...world.accounts.filter((a) => a !== before), { id, contact, known, address, part: null }];
  world.signedIn = id;
  Object.assign(world, part);
  return { isNew: !kept };
}

/** What was done before accounts existed waits for the first person who signs in. */
export function leaveUnclaimed(world: World): void {
  if (world.me) world.unclaimed = takeOut(world);
  Object.assign(world, freshPart(world.clock.realAt));
}
