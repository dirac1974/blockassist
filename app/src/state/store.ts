import type { Services, Unsubscribe } from '../ports';

/** Equal in content. Ports may build a new object for each call; screens should only draw again if it says something new. */
export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every((k) => k in right && same(left[k], right[k]));
}

export interface Reader<T> { subscribe: (cb: () => void) => Unsubscribe; getSnapshot: () => T }

/** What useSyncExternalStore needs: the same object again and again until the content changes. */
export function createReader<T>(subscribe: Reader<T>['subscribe'], read: () => T): Reader<T> {
  let last: { value: T } | null = null;
  return {
    subscribe,
    getSnapshot() {
      const value = read();
      if (!last || !same(last.value, value)) last = { value };
      return last.value;
    },
  };
}

export const TICK = 1000;

export interface Ticker extends Reader<number> { now(): number }

/** One shared timer for every clock on the screen. It runs only while something is watching, and never faster than once a second. */
export function createTicker(services: Pick<Services, 'network' | 'practice'>): Ticker {
  const now = () => services.practice?.now() ?? Date.now();
  const watching = new Set<() => void>();
  let value = now();
  let readAt = Date.now();
  let stop: (() => void) | null = null;

  function read(): void {
    readAt = Date.now();
    const next = now();
    if (next === value) return;
    value = next;
    for (const cb of [...watching]) cb();
  }

  function start(): () => void {
    value = now();
    readAt = Date.now();
    const timer = setInterval(read, TICK);
    // After a skip the time is suddenly different: show it at once, but still not more than once a second.
    const off = services.network.subscribe(() => { if (Date.now() - readAt >= TICK) read(); });
    return () => {
      clearInterval(timer);
      off();
    };
  }

  return {
    now,
    subscribe(cb) {
      watching.add(cb);
      stop ??= start();
      return () => {
        watching.delete(cb);
        if (watching.size > 0) return;
        stop?.();
        stop = null;
      };
    },
    getSnapshot: () => value,
  };
}

const tickers = new WeakMap<object, Ticker>();

export function tickerOf(services: Services): Ticker {
  const known = tickers.get(services);
  if (known) return known;
  const ticker = createTicker(services);
  tickers.set(services, ticker);
  return ticker;
}
