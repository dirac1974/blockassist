import { beforeEach, expect, it, vi } from 'vitest';
import type { Place } from '@blockassist/core';

/** Runs the real hook without a browser: what it would show right now, with its effects done. */
const world = vi.hoisted(() => ({ me: null as { id: string; onboarded: boolean } | null, saved: new Map<string, string>() }));
vi.mock('react', () => ({
  useEffect: (work: () => void) => { work(); },
  useSyncExternalStore: (subscribe: (cb: () => void) => () => void, get: () => unknown) => { subscribe(() => {}); return get(); },
}));
vi.mock('../../state', () => ({ useMe: () => world.me }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => world.saved.get(k) ?? null, setItem: async (k: string, v: string) => { world.saved.set(k, v); }, removeItem: async (k: string) => { world.saved.delete(k); },
} }));

const ANA = { id: 'person-ana', onboarded: true };
const BEA = { id: 'person-bea', onboarded: true };
const CLINIC: Place = { id: 'umc', name: 'University Medical Center', detail: '', at: [-115.17, 36.16], kind: 'medical' };

async function anaGoesToTheClinic() {
  vi.resetModules();
  world.saved.clear();
  const { goingTo, useDraft } = await import('./draft');
  world.me = ANA;
  goingTo(ANA as never, CLINIC);
  return useDraft;
}
let useDraft: Awaited<ReturnType<typeof anaGoesToTheClinic>>;
beforeEach(async () => { useDraft = await anaGoesToTheClinic(); });

it('keeps a trip for the person who planned it', () => {
  expect(useDraft()?.to).toEqual(CLINIC);
});

it('hides it while nobody is signed in, and has it again for the same person', () => {
  world.me = null;
  expect(useDraft()?.to).toBeNull();
  world.me = ANA;
  expect(useDraft()?.to).toEqual(CLINIC);
});

it('neither shows it to another person nor keeps it', () => {
  world.me = BEA;
  expect(useDraft()?.to).toBeNull();
  expect(world.saved.size).toBe(0);
  world.me = ANA;
  expect(useDraft()?.to).toBeNull();
});
