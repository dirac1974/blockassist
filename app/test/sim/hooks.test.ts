import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SimServices } from '../../src/adapters/sim';
import { SECOND, driveTo, onboarded, pass, rideTo, useFakeTime } from './helpers';

/**
 * Runs the real hooks and keeps what each one gives to useSyncExternalStore, so the contract can be checked without a
 * browser: between two notifications the answer must be the same object, or React draws until it gives up (error 185).
 */
type Store = { subscribe: (cb: () => void) => () => void; getSnapshot: () => unknown };
const mounted = vi.hoisted(() => ({ stores: [] as Store[], services: null as unknown }));
vi.mock('react', () => ({
  useMemo: (make: () => unknown) => make(),
  useSyncExternalStore: (subscribe: Store['subscribe'], getSnapshot: Store['getSnapshot']) => {
    mounted.stores.push({ subscribe, getSnapshot });
    return getSnapshot();
  },
}));
vi.mock('../../src/i18n', () => ({ useLanguage: () => ({ lang: 'en' }) }));
vi.mock('../../src/state/ServicesProvider', () => ({ useServices: () => mounted.services }));
const hooks = await import('../../src/state/hooks');

const calls = (id: string): Record<keyof typeof hooks, () => unknown> => ({
  useActiveRide: () => [hooks.useActiveRide('rider'), hooks.useActiveRide('driver')],
  useRide: () => hooks.useRide(id),
  useMyRides: () => [hooks.useMyRides('rider'), hooks.useMyRides('driver')],
  useDriverPosition: () => hooks.useDriverPosition(id),
  useRiderPin: () => hooks.useRiderPin(id),
  useSession: () => hooks.useSession(),
  usePending: () => hooks.usePending(),
  useMoney: () => hooks.useMoney(),
  useNotes: () => hooks.useNotes(),
  useMe: () => hooks.useMe(),
  useNotSaved: () => hooks.useNotSaved(),
  useDriverOnline: () => hooks.useDriverOnline(),
  useOffer: () => hooks.useOffer(),
  useLastDrive: () => hooks.useLastDrive(),
  useMyCar: () => hooks.useMyCar(),
  useWayToPickup: () => hooks.useWayToPickup(id),
  useEarnings: () => hooks.useEarnings(),
  useNeighborsCanDecide: () => hooks.useNeighborsCanDecide(),
  useReviewCases: () => hooks.useReviewCases(),
  useReviewCredits: () => hooks.useReviewCredits(),
  useCommunity: () => hooks.useCommunity(),
  useNow: () => hooks.useNow(),
  usePracticeSpeed: () => hooks.usePracticeSpeed(),
  useNextTrip: () => hooks.useNextTrip(),
  useRiderSays: () => hooks.useRiderSays(id),
});

function mount(services: SimServices, use: () => unknown): Store[] {
  mounted.stores = [];
  mounted.services = services;
  use();
  return mounted.stores;
}

useFakeTime();
beforeEach(() => { mounted.stores = []; });

/** Time goes on while a page is being drawn, but no timer can run then. */
const drawingTakes = (ms: number) => vi.setSystemTime(Date.now() + ms);

describe('every hook, with the clock running', () => {
  it('is in this test', () => {
    expect(Object.keys(calls('')).sort()).toEqual(Object.keys(hooks).sort());
  });

  for (const name of Object.keys(calls('')) as (keyof typeof hooks)[]) {
    it(`${name} answers the same until it is told otherwise`, async () => {
      for (const [mode, go] of [['rider', rideTo], ['driver', driveTo]] as const) {
        const s = await onboarded({}, mode);
        const { id } = await go(s, 'on_the_way');
        for (const { subscribe, getSnapshot } of mount(s, calls(id)[name])) {
          const steady = () => {
            const first = getSnapshot();
            for (let i = 0; i < 5; i++) {
              drawingTakes(20);
              expect(getSnapshot()).toBe(first);
            }
          };
          steady(); // drawn, not yet subscribed
          const off = subscribe(() => {});
          steady();
          await pass(3 * SECOND);
          steady();
          off();
        }
      }
    });
  }

  it('still moves the car, about once a second', async () => {
    const s = await onboarded();
    const { id } = await rideTo(s, 'on_the_way');
    const [store] = mount(s, () => hooks.useDriverPosition(id));
    const seen = new Set<unknown>([store!.getSnapshot()]);
    const off = store!.subscribe(() => seen.add(store!.getSnapshot()));
    await pass(10 * SECOND);
    off();
    expect(seen.size).toBeGreaterThanOrEqual(9);
    expect(seen.size).toBeLessThanOrEqual(12);
  });

  it('does not miss a change between the first draw and subscribing', async () => {
    const s = await onboarded();
    const [store] = mount(s, () => hooks.useMe());
    await s.account.update({ firstName: 'Bea' });
    store!.subscribe(() => {});
    expect(store!.getSnapshot()).toMatchObject({ firstName: 'Bea' });
  });

  it('starts the clock on the right time after nobody was watching', async () => {
    const s = await onboarded();
    const [first] = mount(s, () => hooks.useNow());
    first!.subscribe(() => {})();
    await pass(60 * SECOND);
    const [again] = mount(s, () => hooks.useNow());
    expect(again!.getSnapshot()).toBe(s.practice!.now());
  });
});
