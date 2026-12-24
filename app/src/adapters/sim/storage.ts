import { isTestKey } from '../wallet/standIn';
import { withoutRiders } from './forget';

/** AsyncStorage fits this as it is. */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<readonly string[]>;
}

/** Calls back when something else, such as a second tab, has saved under this key. */
export type WatchStorage = (key: string, changed: (text: string | null) => void) => () => void;

/** Something may be saved but it could not be read, or could not be put aside. Nothing has been written over it. */
export class SavedDataUnreadable extends Error {
  constructor(cause: unknown) { super('Saved data could not be read', { cause }); }
}

export const backupKey = (key: string): string => `${key}.damaged`;

const TRIES = [0, 300, 1000]; // milliseconds to wait before each one
const PATIENCE = 5000;

/** Null means that really nothing is saved. A failure is never mistaken for that. */
export async function readSaved(storage: KeyValueStorage, key: string): Promise<string | null> {
  let reason: unknown;
  for (const pause of TRIES) {
    if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));
    try {
      return await inTime(storage.getItem(key));
    } catch (error) {
      reason = error;
    }
  }
  throw new SavedDataUnreadable(reason);
}

function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Storage does not answer')), PATIENCE); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Keeps copies of damaged data before anything new is saved in its place. They join the ones that are there already. */
export async function setAside(storage: KeyValueStorage, key: string, ...texts: string[]): Promise<void> {
  const before = copiesIn(await readSaved(storage, backupKey(key)));
  try {
    await inTime(storage.setItem(backupKey(key), JSON.stringify([...new Set([...before, ...texts].map(cleaned))])));
  } catch (error) {
    throw new SavedDataUnreadable(error);
  }
}

/** Copies made by an earlier version still name the people somebody drove, and their addresses. */
export async function cleanCopies(storage: KeyValueStorage, key: string): Promise<void> {
  try {
    const copies = copiesIn(await inTime(storage.getItem(backupKey(key))));
    if (copies.some((copy) => cleaned(copy) !== copy)) await inTime(storage.setItem(backupKey(key), JSON.stringify(copies.map(cleaned))));
  } catch { /* tried again the next time the app is opened */ }
}

/**
 * For the mode the app is not in: nobody opens what is saved there, so riders would stay in it until somebody does. `read`
 * erases them. What cannot be read stays unreadable, only without them. If a tab in that mode saves meanwhile, it does this itself.
 */
export async function cleanSaved(storage: KeyValueStorage, key: string, read: (text: string) => { world: object; damaged: string[] } | null): Promise<void> {
  try {
    await cleanCopies(storage, key);
    const text = await inTime(storage.getItem(key));
    if (!text) return;
    const known = read(text);
    if (known && known.damaged.length > 0) await setAside(storage, key, ...known.damaged);
    const clean = known ? JSON.stringify(known.world) : cleaned(text);
    if (clean !== text && await inTime(storage.getItem(key)) === text) await inTime(storage.setItem(key, clean));
  } catch { /* tried again the next time the app is opened */ }
}

/** The copies that were set aside, oldest first. Earlier versions kept a single one, as it was. */
export function copiesIn(text: string | null): string[] {
  if (!text) return [];
  try {
    const copies: unknown = JSON.parse(text);
    if (Array.isArray(copies) && copies.every((c) => typeof c === 'string')) return copies;
  } catch { /* an earlier version's copy of something that is not JSON */ }
  return [text];
}

/** A whole saved world can hold the number or address somebody was just signing in with. Works also if it is cut off. */
const withoutContact = (text: string): string => text.replace(/"value":"(?:[^"\\]|\\.?)*"?/g, '"value":""');
const cleaned = (text: string): string => withoutRiders(withoutContact(text));

/** Everything this app keeps about a person, whichever screen saved it. The language stays: it is needed to start again. */
export const isPersonal = (key: string): boolean => key.startsWith('blockassist.') && key !== 'blockassist.language';

/** Erases the saved data, any damaged copy of it, and whatever screens have saved for themselves. */
export async function erase(storage: KeyValueStorage, key: string, others: string[] = []): Promise<void> {
  await remove(storage, new Set([key, backupKey(key), ...others, ...await personalKeys(storage)]));
}

/** Erases only what screens have saved for themselves, for somebody who leaves but may come back. */
export async function eraseDrafts(storage: KeyValueStorage, key: string): Promise<void> {
  const kept = [key, backupKey(key)];
  await remove(storage, (await personalKeys(storage)).filter((k) => !kept.includes(k) && !isTestKey(k)));
}

const personalKeys = async (storage: KeyValueStorage): Promise<string[]> => (await inTime(storage.getAllKeys()).catch(() => [])).filter(isPersonal);

async function remove(storage: KeyValueStorage, keys: Iterable<string>): Promise<void> {
  await Promise.all([...keys].map((k) => inTime(storage.removeItem(k)).catch(() => {})));
}

/**
 * Writes the newest text, one write at a time, so an older one can never land on top of a newer one. The first write
 * starts at once. A phone that cannot save (full, private window) still works until the app is closed; `failing` tells
 * so, and `changed` is called when that begins and when it ends.
 */
export function createSaver(storage: KeyValueStorage, key: string, changed: () => void) {
  let failing = false;
  let waiting: string | null = null;
  let writing: Promise<void> | null = null;

  async function drain(): Promise<void> {
    while (waiting !== null) {
      const text = waiting;
      waiting = null;
      const failed = await storage.setItem(key, text).then(() => false, () => true); // the next change tries again
      if (failed === failing) continue;
      failing = failed;
      changed();
    }
    writing = null;
  }

  return {
    save(text: string): void {
      waiting = text;
      writing ??= drain();
    },
    async clear(others: string[]): Promise<void> {
      waiting = null;
      await writing;
      await erase(storage, key, others);
    },
    failing: (): boolean => failing,
    settled: (): Promise<void> => writing ?? Promise.resolve(),
  };
}
