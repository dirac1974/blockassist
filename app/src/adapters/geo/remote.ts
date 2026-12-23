// EXPO_PUBLIC_GEO=bundled turns every map, search and routing request off. Expo replaces this
// expression at build time, so it must stay written out in full.
export const REMOTE_GEO = process.env.EXPO_PUBLIC_GEO !== 'bundled';

export type GetJson = (url: string, timeoutMs: number, signal?: AbortSignal) => Promise<unknown>;

export const getJson: GetJson = async (url, timeoutMs, signal) => {
  const stop = new AbortController();
  const abort = () => stop.abort();
  const timer = setTimeout(abort, timeoutMs);
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  try {
    const answer = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'origin' });
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    return await answer.json();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
};

// After three failures in a row, stop asking for a minute so nobody waits for a timeout again and again.
// Without a connection, do not ask at all: it cannot work, and it must not count as a failure.
export function createBreaker(now: () => number = Date.now) {
  let failures = 0;
  let closedUntil = 0;
  return {
    open: () => globalThis.navigator?.onLine !== false && now() >= closedUntil,
    worked: () => { failures = 0; },
    failed: () => {
      failures += 1;
      if (failures >= 3) {
        failures = 0;
        closedUntil = now() + 60_000;
      }
    },
  };
}

export function createCache<T>(size: number) {
  const items = new Map<string, T>();
  return {
    get: (key: string) => items.get(key),
    drop: (key: string) => void items.delete(key),
    set: (key: string, value: T) => {
      items.delete(key);
      items.set(key, value);
      if (items.size > size) items.delete(items.keys().next().value!);
    },
  };
}
