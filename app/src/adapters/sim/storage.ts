/** AsyncStorage fits this as it is. */
export interface KeyValueStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Calls back when something else, such as a second tab, has saved under this key. */
export type WatchStorage = (key: string, changed: (text: string | null) => void) => () => void;

/**
 * Writes the newest text, one write at a time, so an older one can never land on top of a newer one. The first write
 * starts at once. A phone that cannot save (full, private window) still works until the app is closed.
 */
export function createSaver(storage: KeyValueStorage, key: string) {
  let waiting: string | null = null;
  let writing: Promise<void> | null = null;

  async function drain(): Promise<void> {
    while (waiting !== null) {
      const text = waiting;
      waiting = null;
      try {
        await storage.setItem(key, text);
      } catch {
        // Nothing useful to tell the person: practice goes on, and the next change tries again.
      }
    }
    writing = null;
  }

  return {
    save(text: string): void {
      waiting = text;
      writing ??= drain();
    },
    async clear(): Promise<void> {
      waiting = null;
      await writing;
      await storage.removeItem(key).catch(() => {});
    },
    settled: (): Promise<void> => writing ?? Promise.resolve(),
  };
}
