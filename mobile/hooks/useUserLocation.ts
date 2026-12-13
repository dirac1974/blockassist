import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';

// LV-002 / LV-001 / LV-005 location source.
//
// LOC-001 wires the real expo-location flow:
//   - Foreground permission request.
//   - One-shot getCurrentPositionAsync on grant.
//   - Continuous watchPositionAsync that updates state as the user moves.
//   - On denial / restricted: fall back to DEMO_LOCATION so downstream
//     screens still render and we don't crash the app.

export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'restricted';

export interface UserLocation {
  lat: number;
  lng: number;
  /** Epoch ms of the last fix. */
  ts: number;
  /** Estimated accuracy in meters; null if unknown. */
  accuracyM: number | null;
  /** True when the demo fallback is in use. */
  demo: boolean;
}

export interface UseUserLocationResult {
  status: PermissionStatus;
  location: UserLocation | null;
  /** Imperative re-request (used by the safety screen when the user taps Allow). */
  request: () => Promise<void>;
}

export const DEMO_LOCATION: UserLocation = {
  lat: 36.1147,
  lng: -115.1728, // near Bellagio
  ts: 0,
  accuracyM: null,
  demo: true,
};

export interface UseUserLocationOpts {
  /** Override `Date.now`-style clock for tests. */
  now?: () => number;
  /** If true, do not call expo-location at all and return DEMO_LOCATION (useful for offline UI work). */
  forceDemo?: boolean;
}

export interface Removable {
  remove: () => void;
}

/**
 * Holds at most one live location subscription. set() removes the previous
 * one first; clear() removes the current one. Extracted so the leak rules are
 * testable without rendering the hook.
 */
export class WatcherSlot {
  private current: Removable | null = null;

  set(sub: Removable): void {
    this.clear();
    this.current = sub;
  }

  clear(): void {
    const sub = this.current;
    this.current = null;
    sub?.remove();
  }

  get active(): boolean {
    return this.current !== null;
  }
}

export function useUserLocation(opts: UseUserLocationOpts = {}): UseUserLocationResult {
  const now = opts.now ?? (() => Date.now());
  const [status, setStatus] = useState<PermissionStatus>('unknown');
  const [location, setLocation] = useState<UserLocation | null>(null);
  const watcherRef = useRef(new WatcherSlot());
  const mountedRef = useRef(true);
  // Bumped on every request() and on unmount so stale in-flight async work
  // (a slow getCurrentPositionAsync, a late watch callback) can detect it has
  // been superseded and skip its setState — preventing update-after-unmount
  // warnings and one request clobbering a newer one's result.
  const requestSeqRef = useRef(0);

  const applyPermission = (perm: Location.PermissionResponse): PermissionStatus => {
    if (perm.status === 'granted') return 'granted';
    if (perm.canAskAgain === false) return 'restricted';
    return 'denied';
  };

  const startWatch = async (seq: number): Promise<void> => {
    watcherRef.current.clear();
    const sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, distanceInterval: 25, timeInterval: 5_000 },
      (pos) => {
        if (!mountedRef.current || seq !== requestSeqRef.current) return;
        setLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          ts: pos.timestamp ?? now(),
          accuracyM: pos.coords.accuracy ?? null,
          demo: false,
        });
      },
    );
    // If unmounted or superseded while awaiting subscription setup, drop it.
    if (!mountedRef.current || seq !== requestSeqRef.current) {
      sub.remove();
      return;
    }
    watcherRef.current.set(sub);
  };

  const request = async (): Promise<void> => {
    const seq = ++requestSeqRef.current;
    const live = (): boolean => mountedRef.current && seq === requestSeqRef.current;
    // Drop the previous watcher up front: a re-request that ends in denial or an
    // error must not leave the old subscription running.
    watcherRef.current.clear();

    if (opts.forceDemo) {
      if (live()) {
        setStatus('granted');
        setLocation({ ...DEMO_LOCATION, ts: now() });
      }
      return;
    }
    try {
      const perm = await Location.requestForegroundPermissionsAsync();
      const next = applyPermission(perm);
      if (live()) setStatus(next);
      if (next !== 'granted') {
        if (live()) setLocation({ ...DEMO_LOCATION, ts: now() });
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (!live()) return;
      setLocation({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        ts: pos.timestamp ?? now(),
        accuracyM: pos.coords.accuracy ?? null,
        demo: false,
      });
      // A watch failure must NOT undo an already-granted state with a real fix
      // in hand — keep the fix; we simply lose continuous updates.
      try {
        await startWatch(seq);
      } catch {
        /* one-shot fix stands; no live tracking */
      }
    } catch {
      if (live()) {
        setStatus('denied');
        setLocation({ ...DEMO_LOCATION, ts: now() });
      }
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    void request();
    return () => {
      mountedRef.current = false;
      // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: bump the shared seq so in-flight closures self-invalidate
      requestSeqRef.current++; // invalidate any in-flight request + watcher
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the slot object is stable for the hook's lifetime
      watcherRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { status, location, request };
}

/**
 * Pure helper for resolving a (possibly absent) location to either the real
 * coords or the demo fallback. Used by screens that want to render
 * something useful even before permission is granted.
 */
export function resolveLocation(loc: UserLocation | null): UserLocation {
  return loc ?? DEMO_LOCATION;
}

/**
 * Pure mapping from expo-location PermissionResponse to our internal status.
 * Extracted so tests can pin the rules without spinning up the hook.
 */
export function permissionStatusFrom(perm: { status: string; canAskAgain?: boolean }): PermissionStatus {
  if (perm.status === 'granted') return 'granted';
  if (perm.canAskAgain === false) return 'restricted';
  return 'denied';
}
