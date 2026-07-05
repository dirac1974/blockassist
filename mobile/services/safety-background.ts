// SAFETY-001: register a background task that ticks the safety state
// machine while the phone is locked.
//
// expo-task-manager runs a JS function periodically while the app is
// backgrounded. The function persists the next session state to
// expo-secure-store so the UI can pick it up on next foreground.
//
// Limitations (documented for Mobile Lead):
//   - iOS background-fetch is best-effort; intervals can stretch to
//     hours under low battery / Low Power Mode.
//   - Android requires the FOREGROUND_SERVICE permission (already in
//     app.json) and an active "Trip" notification for reliable wakeups.
//   - This is a soft escalation. For hard SOS (call 911 / page
//     emergency contacts) the user MUST act inside the app; we do
//     not auto-dial.

import * as TaskManager from 'expo-task-manager';
import { setItemAsync, getItemAsync, deleteItemAsync } from 'expo-secure-store';
import { SafetySession, tickSafetyStatus } from './night-mode';

/**
 * Mirrors expo-background-fetch's BackgroundFetchResult so the task can report a
 * result to the OS without pulling in the dependency before it is wired up.
 * When expo-background-fetch lands, replace with the real enum.
 */
export enum SafetyTaskResult {
  NoData = 1,
  NewData = 2,
  Failed = 3,
}

export const SAFETY_BACKGROUND_TASK = 'blockassist.safety.background-tick';
const KEY_SAFETY_SESSION = 'blockassist:safety-session:v1';

/**
 * Register the safety background task. Idempotent — re-registering with
 * the same name is a no-op in expo-task-manager.
 *
 * The task body reads the persisted session, applies tickSafetyStatus,
 * and writes the result back. If no session is persisted, it exits early.
 */
export function registerSafetyBackgroundTask(): void {
  if (TaskManager.isTaskDefined(SAFETY_BACKGROUND_TASK)) return;
  TaskManager.defineTask(SAFETY_BACKGROUND_TASK, async (): Promise<SafetyTaskResult> => {
    // Never let a secure-store failure escape as an unhandled rejection: this
    // runs headless while the phone is locked, and an escaping rejection can
    // silently kill the task (and, on iOS, deprioritize future wakeups).
    try {
      const raw = await getItemAsync(KEY_SAFETY_SESSION);
      if (!raw) return SafetyTaskResult.NoData;
      const parsed = safeParseSession(raw);
      if (!parsed) return SafetyTaskResult.NoData;
      const next = tickSafetyStatus(parsed);
      if (next === parsed) return SafetyTaskResult.NoData; // no transition; nothing to write.
      await setItemAsync(KEY_SAFETY_SESSION, JSON.stringify(next));
      return SafetyTaskResult.NewData;
    } catch {
      return SafetyTaskResult.Failed;
    }
  });
}

/** Persist the active session so the background task can read + advance it. */
export async function persistSafetySession(session: SafetySession): Promise<void> {
  await setItemAsync(KEY_SAFETY_SESSION, JSON.stringify(session));
}

/** Load and parse the persisted session (or null). */
export async function loadPersistedSafetySession(): Promise<SafetySession | null> {
  const raw = await getItemAsync(KEY_SAFETY_SESSION);
  if (!raw) return null;
  return safeParseSession(raw);
}

/** Clear the persisted session. Deletes the key rather than storing '' — some
 * SecureStore backends reject empty values, and a lingering empty key is a
 * data-model smell. */
export async function clearPersistedSafetySession(): Promise<void> {
  await deleteItemAsync(KEY_SAFETY_SESSION);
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
  return {
    startedAt: s.startedAt,
    lastCheckInAt: s.lastCheckInAt,
    status: s.status,
    emergencyContacts: s.emergencyContacts.filter((c): c is string => typeof c === 'string'),
    tripNote: typeof s.tripNote === 'string' ? s.tripNote : undefined,
  };
}

function isValidStatus(v: string): v is SafetySession['status'] {
  return v === 'inactive' || v === 'active' || v === 'late' || v === 'sos';
}
