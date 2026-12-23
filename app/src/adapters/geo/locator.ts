import type { Located, Locator } from '../../ports';

const TIMEOUT = 10_000;
const OLDEST = 120_000;
const ROUGHEST = 500; // meters. Computers without GPS are sometimes placed kilometers away.

// The part of expo-location used here, so tests can stand in for a phone.
export interface LocationModule {
  requestForegroundPermissionsAsync(): Promise<{ granted: boolean; status: string }>;
  hasServicesEnabledAsync(): Promise<boolean>;
  getCurrentPositionAsync(options: object): Promise<{ timestamp: number; coords: { latitude: number; longitude: number; accuracy: number | null } }>;
}

// Reports a position only when the phone gives a fresh and close one. A position outside the Las Vegas
// area is real, so it is reported as it is; screens ask inServiceArea() and say so.
export function createLocator(location: LocationModule, now: () => number = Date.now): Locator {
  let running: Promise<Located> | null = null;

  async function locate(): Promise<Located> {
    try {
      const permission = await location.requestForegroundPermissionsAsync();
      if (!permission.granted) return { status: permission.status === 'denied' ? 'denied' : 'unavailable' };
      if (!(await location.hasServicesEnabledAsync())) return { status: 'unavailable' };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), TIMEOUT); });
      // maximumAge matters on the web: expo-location otherwise accepts a position of any age.
      const fix = await Promise.race([location.getCurrentPositionAsync({ accuracy: 4, maximumAge: OLDEST, timeout: TIMEOUT }), late]).finally(() => clearTimeout(timer));
      if (!fix) return { status: 'unavailable' };
      const { latitude, longitude, accuracy } = fix.coords;
      const fresh = now() - fix.timestamp <= OLDEST;
      const close = accuracy !== null && accuracy <= ROUGHEST;
      if (!fresh || !close || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return { status: 'unavailable' };
      return { status: 'ok', at: [longitude, latitude] };
    } catch (error) {
      return { status: (error as { code?: unknown } | null)?.code === 1 ? 'denied' : 'unavailable' }; // 1: PERMISSION_DENIED in browsers
    }
  }

  return {
    current() {
      running ??= locate().finally(() => { running = null; });
      return running;
    },
  };
}
