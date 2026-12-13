// Pure helpers in useUserLocation are testable without rendering the hook.
// Hook behaviour itself needs @testing-library/react-hooks; deferred.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { DEMO_LOCATION, WatcherSlot, permissionStatusFrom, resolveLocation } from '../useUserLocation';

const here = dirname(fileURLToPath(import.meta.url));

describe('resolveLocation', () => {
  it('returns the demo location when none is passed', () => {
    expect(resolveLocation(null)).toBe(DEMO_LOCATION);
  });
  it('returns the real location when present', () => {
    const real = { lat: 36.0, lng: -115.0, ts: 1, accuracyM: 5, demo: false };
    expect(resolveLocation(real)).toBe(real);
  });
});

describe('DEMO_LOCATION sanity', () => {
  it('is inside the Strip zone bounds (sanity)', () => {
    expect(DEMO_LOCATION.lat).toBeGreaterThan(36);
    expect(DEMO_LOCATION.lat).toBeLessThan(37);
    expect(DEMO_LOCATION.lng).toBeLessThan(-115);
    expect(DEMO_LOCATION.lng).toBeGreaterThan(-116);
  });
  it('is flagged as demo', () => {
    expect(DEMO_LOCATION.demo).toBe(true);
  });
});

describe('permissionStatusFrom', () => {
  it('granted → granted', () => {
    expect(permissionStatusFrom({ status: 'granted' })).toBe('granted');
  });
  it('denied + canAskAgain=true → denied', () => {
    expect(permissionStatusFrom({ status: 'denied', canAskAgain: true })).toBe('denied');
  });
  it('denied + canAskAgain=false → restricted (cannot prompt again)', () => {
    expect(permissionStatusFrom({ status: 'denied', canAskAgain: false })).toBe('restricted');
  });
  it('undetermined → denied (treated as not-yet-granted)', () => {
    expect(permissionStatusFrom({ status: 'undetermined', canAskAgain: true })).toBe('denied');
  });
  it('any non-granted with canAskAgain=false → restricted', () => {
    expect(permissionStatusFrom({ status: 'undetermined', canAskAgain: false })).toBe('restricted');
  });
});

describe('WatcherSlot (no leaked location watchers)', () => {
  const sub = (): { remove: ReturnType<typeof vi.fn> } => ({ remove: vi.fn() });

  it('set() removes the previous watcher before keeping the new one', () => {
    const slot = new WatcherSlot();
    const a = sub();
    const b = sub();
    slot.set(a);
    slot.set(b);
    expect(a.remove).toHaveBeenCalledTimes(1);
    expect(b.remove).not.toHaveBeenCalled();
    expect(slot.active).toBe(true);
  });

  it('clear() (start of request() and unmount) removes the current watcher once', () => {
    const slot = new WatcherSlot();
    const a = sub();
    slot.set(a);
    slot.clear();
    slot.clear();
    expect(a.remove).toHaveBeenCalledTimes(1);
    expect(slot.active).toBe(false);
  });

  it('the hook clears the slot at the start of request()', () => {
    const src = readFileSync(resolve(here, '../useUserLocation.ts'), 'utf8');
    const body = src.slice(src.indexOf('const request = async'));
    const clearAt = body.indexOf('watcherRef.current.clear()');
    const permAt = body.indexOf('requestForegroundPermissionsAsync');
    expect(clearAt).toBeGreaterThan(-1);
    expect(clearAt).toBeLessThan(permAt);
  });
});
