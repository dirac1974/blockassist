import { afterEach, describe, expect, it, vi } from 'vitest';
import { inServiceArea } from '../../src/adapters/geo/area';
import { createLocator, type LocationModule } from '../../src/adapters/geo/locator';

const NOW = 1_000_000;
const phone = (over: Partial<LocationModule> = {}, coords = {}, age = 0): LocationModule => ({
  requestForegroundPermissionsAsync: async () => ({ granted: true, status: 'granted' }),
  hasServicesEnabledAsync: async () => true,
  getCurrentPositionAsync: async () => ({ timestamp: NOW - age, coords: { latitude: 36.1, longitude: -115.2, accuracy: 20, ...coords } }),
  ...over,
});
const locate = (m: LocationModule) => createLocator(m, () => NOW).current();

describe('locator', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('reports a fresh, close position', async () => { expect(await locate(phone())).toEqual({ status: 'ok', at: [-115.2, 36.1] }); });

  it('reports a position outside the area as it is', async () => {
    const found = await locate(phone({}, { latitude: 40, longitude: -74 }));
    expect(found).toEqual({ status: 'ok', at: [-74, 40] });
    expect(inServiceArea([-74, 40])).toBe(false);
  });

  it('tells a refusal from a failure', async () => {
    expect(await locate(phone({ requestForegroundPermissionsAsync: async () => ({ granted: false, status: 'denied' }) }))).toEqual({ status: 'denied' });
    expect(await locate(phone({ requestForegroundPermissionsAsync: async () => ({ granted: false, status: 'granted' }) }))).toEqual({ status: 'unavailable' });
    expect(await locate(phone({ getCurrentPositionAsync: async () => { throw Object.assign(new Error(), { code: 1 }); } }))).toEqual({ status: 'denied' });
    expect(await locate(phone({ hasServicesEnabledAsync: async () => false }))).toEqual({ status: 'unavailable' });
    expect(await locate(phone({ requestForegroundPermissionsAsync: async () => { throw new Error('no API'); } }))).toEqual({ status: 'unavailable' });
  });

  it.each([['old', {}, 200_000], ['rough', { accuracy: 5000 }, 0], ['of unknown accuracy', { accuracy: null }, 0], ['broken', { latitude: NaN }, 0]])(
    'does not pass on a position that is %s', async (_, coords, age) => { expect(await locate(phone({}, coords, age))).toEqual({ status: 'unavailable' }); },
  );

  it('gives up after 10 seconds, and asks the phone only once at a time', async () => {
    vi.useFakeTimers();
    const ask = vi.fn(() => new Promise<never>(() => {}));
    const locator = createLocator(phone({ getCurrentPositionAsync: ask }), () => NOW);
    const both = Promise.all([locator.current(), locator.current()]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await both).toEqual([{ status: 'unavailable' }, { status: 'unavailable' }]);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});
