// SAFETY-001 / MOBILE-007: background safety escalation.
//
// The task is defined at module top level (expo-task-manager requires the
// definition to exist when the JS bundle boots headless) and app/_layout.tsx
// imports this module so that happens on every launch. A session start
// registers the task with expo-background-fetch; ending the session
// unregisters it.
//
// Every read-modify-write of the persisted session goes through
// updatePersistedSession(), which re-reads the store right before writing and
// drops the write if the session was cleared, replaced or changed while we
// were working (a fresh user check-in still wins). That prevents a background
// tick from resurrecting an ended session or overwriting a newer check-in.
//
// Limitations:
//   - iOS background fetch is best-effort; the OS may stretch the interval to
//     hours (Low Power Mode, rarely used apps). 60 s is a floor, not a promise.
//   - SOS currently schedules a local notification on this device only.
//     notifyEmergencyContacts() is the hook point for SMS / server paging,
//     which is not built yet: no contact is messaged today.

import * as TaskManager from 'expo-task-manager';
import * as BackgroundFetch from 'expo-background-fetch';
import * as SecureStore from 'expo-secure-store';
import * as Notifications from 'expo-notifications';
import { SafetySession, checkIn, startSession, tickSafetyStatus, triggerSOS } from './night-mode';
import { EmergencyContact, loadEmergencyContacts } from '../lib/secure-store';

// Re-export of expo-background-fetch's result enum (value + type) under the name tests and callers use.
export { BackgroundFetchResult as SafetyTaskResult } from 'expo-background-fetch';
const Result = BackgroundFetch.BackgroundFetchResult;

export const SAFETY_BACKGROUND_TASK = 'blockassist.safety.background-tick';
export const SAFETY_FETCH_MIN_INTERVAL_S = 60;
const KEY_SAFETY_SESSION = 'blockassist:safety-session:v1';

// Readable while the phone is locked (after the first unlock since boot), which
// is exactly when the background task runs.
export const SAFETY_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

export function registerSafetyBackgroundTask(): void {
  if (TaskManager.isTaskDefined(SAFETY_BACKGROUND_TASK)) return;
  TaskManager.defineTask(SAFETY_BACKGROUND_TASK, async (): Promise<BackgroundFetch.BackgroundFetchResult> => runSafetyBackgroundTick());
}

registerSafetyBackgroundTask();

/** Body of the background task. Never throws: an escaping rejection can kill the headless task. */
export async function runSafetyBackgroundTick(now: number = Date.now()): Promise<BackgroundFetch.BackgroundFetchResult> {
  try {
    const result = await updatePersistedSession((s) => tickSafetyStatus(s, now), now);
    return result.changed ? Result.NewData : Result.NoData;
  } catch {
    return Result.Failed;
  }
}

export interface SosNotifyResult {
  localNotificationScheduled: boolean;
  /** Contacts actually messaged. Always 0 until SMS / server paging is built. */
  contactsMessaged: number;
}

/**
 * Hook point for paging emergency contacts. Today it ONLY schedules a local
 * notification on this device; it does not message any contact. Replace the
 * body with the SMS / server call when that service exists.
 */
export async function notifyEmergencyContacts(contacts: readonly EmergencyContact[]): Promise<SosNotifyResult> {
  const names = contacts.map((c) => c.name).join(', ');
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Safety SOS active',
        body: contacts.length > 0
          ? `You missed your check-in. Your contacts were NOT messaged automatically. Call or text ${names} now.`
          : 'You missed your check-in. No emergency contacts are saved. Call 911 if you need help.',
        data: { kind: 'safety-sos' },
      },
      trigger: null,
    });
    return { localNotificationScheduled: true, contactsMessaged: 0 };
  } catch {
    return { localNotificationScheduled: false, contactsMessaged: 0 };
  }
}

async function loadContactsForSos(session: SafetySession): Promise<EmergencyContact[]> {
  try {
    const stored = await loadEmergencyContacts();
    if (stored.length > 0) return stored;
  } catch {
    /* locked keychain or corrupt store: fall back to the phones captured at session start */
  }
  return session.emergencyContacts.map((phone, i) => ({ id: `session-${i}`, name: phone, phone }));
}

/**
 * Runs once per SOS episode on the transition into `sos`: loads the contacts
 * into the session and fires the local notification. Idempotent via
 * sosNotifiedAt (cleared again by a check-in).
 */
export async function escalateIfSos(session: SafetySession, now: number = Date.now()): Promise<SafetySession> {
  if (session.status !== 'sos' || session.sosNotifiedAt !== undefined) return session;
  const contacts = await loadContactsForSos(session);
  await notifyEmergencyContacts(contacts);
  return { ...session, emergencyContacts: contacts.map((c) => c.phone), sosNotifiedAt: now };
}

/**
 * May `next` (computed from `base`) be written over `latest` (just re-read)?
 * Never onto a cleared or replaced session; never over a newer check-in.
 * If anything else changed meanwhile, only a fresh check-in may still win.
 */
export function canWrite(base: SafetySession, latest: SafetySession | null, next: SafetySession): boolean {
  if (!latest) return false;
  if (latest.startedAt !== base.startedAt) return false;
  if (latest.lastCheckInAt > next.lastCheckInAt) return false;
  if (JSON.stringify(latest) === JSON.stringify(base)) return true;
  return next.lastCheckInAt > latest.lastCheckInAt;
}

export interface UpdateResult {
  /** The persisted session after the call (null when none / cleared). */
  session: SafetySession | null;
  changed: boolean;
}

/**
 * Read-modify-write with race protection. `apply` must be pure; escalation
 * (contacts + notification) happens here, then the store is re-read and the
 * write is skipped unless canWrite() allows it.
 */
export async function updatePersistedSession(
  apply: (s: SafetySession) => SafetySession,
  now: number = Date.now(),
): Promise<UpdateResult> {
  const base = await loadPersistedSafetySession();
  if (!base) return { session: null, changed: false };
  const next = await escalateIfSos(apply(base), now);
  if (JSON.stringify(next) === JSON.stringify(base)) return { session: base, changed: false };

  const latest = await loadPersistedSafetySession();
  if (!canWrite(base, latest, next)) return { session: latest, changed: false };
  await writeSession(next);
  return { session: next, changed: true };
}

export async function tickSafetySession(now: number = Date.now()): Promise<UpdateResult> {
  return updatePersistedSession((s) => tickSafetyStatus(s, now), now);
}

export async function checkInSafetySession(now: number = Date.now()): Promise<UpdateResult> {
  return updatePersistedSession((s) => checkIn(s, now), now);
}

export async function triggerSafetySos(now: number = Date.now()): Promise<UpdateResult> {
  return updatePersistedSession((s) => triggerSOS(s), now);
}

/**
 * Start a session: ask for notification permission, capture the contacts,
 * persist, and register the background fetch task. Permission / registration
 * failures do not block the session; the foreground timer still escalates.
 */
export async function startSafetySession(now: number = Date.now(), tripNote?: string): Promise<SafetySession> {
  try {
    await Notifications.requestPermissionsAsync();
  } catch {
    /* SOS falls back to the in-app status if notifications are refused */
  }
  let phones: string[] = [];
  try {
    phones = (await loadEmergencyContacts()).map((c) => c.phone);
  } catch {
    phones = [];
  }
  const session = startSession(now, phones, tripNote);
  await writeSession(session);
  try {
    registerSafetyBackgroundTask();
    if (!(await TaskManager.isTaskRegisteredAsync(SAFETY_BACKGROUND_TASK))) {
      await BackgroundFetch.registerTaskAsync(SAFETY_BACKGROUND_TASK, {
        minimumInterval: SAFETY_FETCH_MIN_INTERVAL_S,
        stopOnTerminate: false,
        startOnBoot: true,
      });
    }
  } catch {
    /* background fetch unavailable (simulator, restricted); foreground still ticks */
  }
  return session;
}

/** End the session: clear storage first, then unregister the background task. */
export async function endSafetySession(): Promise<void> {
  await clearPersistedSafetySession();
  try {
    if (await TaskManager.isTaskRegisteredAsync(SAFETY_BACKGROUND_TASK)) {
      await BackgroundFetch.unregisterTaskAsync(SAFETY_BACKGROUND_TASK);
    }
  } catch {
    /* already unregistered */
  }
}

async function writeSession(session: SafetySession): Promise<void> {
  await SecureStore.setItemAsync(KEY_SAFETY_SESSION, JSON.stringify(session), SAFETY_STORE_OPTIONS);
}

/** Unconditional write. Prefer updatePersistedSession for anything but a fresh start. */
export async function persistSafetySession(session: SafetySession): Promise<void> {
  await writeSession(session);
}

export async function loadPersistedSafetySession(): Promise<SafetySession | null> {
  const raw = await SecureStore.getItemAsync(KEY_SAFETY_SESSION, SAFETY_STORE_OPTIONS);
  if (!raw) return null;
  return safeParseSession(raw);
}

/** Deletes the key rather than storing '' (some SecureStore backends reject empty values). */
export async function clearPersistedSafetySession(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY_SAFETY_SESSION, SAFETY_STORE_OPTIONS);
}

export function safeParseSession(raw: string): SafetySession | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const s = parsed as Record<string, unknown>;
  if (typeof s.startedAt !== 'number') return null;
  if (typeof s.lastCheckInAt !== 'number') return null;
  if (typeof s.status !== 'string') return null;
  if (!isValidStatus(s.status)) return null;
  if (!Array.isArray(s.emergencyContacts)) return null;
  const out: SafetySession = {
    startedAt: s.startedAt,
    lastCheckInAt: s.lastCheckInAt,
    status: s.status,
    emergencyContacts: s.emergencyContacts.filter((c): c is string => typeof c === 'string'),
    tripNote: typeof s.tripNote === 'string' ? s.tripNote : undefined,
  };
  if (typeof s.sosNotifiedAt === 'number') out.sosNotifiedAt = s.sosNotifiedAt;
  return out;
}

function isValidStatus(v: string): v is SafetySession['status'] {
  return v === 'inactive' || v === 'active' || v === 'late' || v === 'sos';
}
