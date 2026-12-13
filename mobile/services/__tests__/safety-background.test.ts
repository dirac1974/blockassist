import { beforeEach, describe, expect, it } from 'vitest';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import * as NotificationsMock from '../../test-mocks/expo-notifications';
import * as SecureStoreMock from '../../test-mocks/expo-secure-store';
import {
  SAFETY_BACKGROUND_TASK,
  SAFETY_FETCH_MIN_INTERVAL_S,
  SafetyTaskResult,
  canWrite,
  checkInSafetySession,
  clearPersistedSafetySession,
  endSafetySession,
  loadPersistedSafetySession,
  notifyEmergencyContacts,
  persistSafetySession,
  registerSafetyBackgroundTask,
  runSafetyBackgroundTick,
  safeParseSession,
  startSafetySession,
  tickSafetySession,
  triggerSafetySos,
} from '../safety-background';
import { CHECK_IN_INTERVAL_MIN, SOS_AUTO_TRIGGER_MIN, SafetySession, checkIn, startSession } from '../night-mode';
import { saveEmergencyContacts } from '../../lib/secure-store';

const SESSION_KEY = 'blockassist:safety-session:v1';
const OVERDUE_FOR_SOS_MS = (CHECK_IN_INTERVAL_MIN + SOS_AUTO_TRIGGER_MIN) * 60_000 + 60_000;

beforeEach(() => {
  (TaskManager as unknown as { __reset: () => void }).__reset();
  (SecureStore as unknown as { __reset: () => void }).__reset();
  NotificationsMock.__reset();
});

describe('registerSafetyBackgroundTask', () => {
  it('defines the task with the expected name', () => {
    registerSafetyBackgroundTask();
    expect(TaskManager.isTaskDefined(SAFETY_BACKGROUND_TASK)).toBe(true);
  });
  it('is idempotent', () => {
    registerSafetyBackgroundTask();
    registerSafetyBackgroundTask();
    registerSafetyBackgroundTask();
    expect(TaskManager.isTaskDefined(SAFETY_BACKGROUND_TASK)).toBe(true);
  });
});

describe('background task body', () => {
  it('no-ops when there is no persisted session', async () => {
    registerSafetyBackgroundTask();
    await (TaskManager as unknown as { __fire: (name: string) => Promise<void> }).__fire(SAFETY_BACKGROUND_TASK);
    expect(await loadPersistedSafetySession()).toBeNull();
  });

  it('escalates active → late once the check-in window passes', async () => {
    registerSafetyBackgroundTask();
    const t0 = Date.now() - CHECK_IN_INTERVAL_MIN * 60_000 - 30_000; // 30s past the window
    await persistSafetySession({ ...startSession(t0), startedAt: t0, lastCheckInAt: t0 });
    await (TaskManager as unknown as { __fire: (name: string) => Promise<void> }).__fire(SAFETY_BACKGROUND_TASK);
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('late');
  });

  it('escalates active → sos once the late+SOS window passes', async () => {
    registerSafetyBackgroundTask();
    const t0 = Date.now() - (CHECK_IN_INTERVAL_MIN + SOS_AUTO_TRIGGER_MIN) * 60_000 - 60_000;
    await persistSafetySession({ ...startSession(t0), startedAt: t0, lastCheckInAt: t0 });
    await (TaskManager as unknown as { __fire: (name: string) => Promise<void> }).__fire(SAFETY_BACKGROUND_TASK);
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('sos');
  });

  it('does not regress sos (sticky)', async () => {
    registerSafetyBackgroundTask();
    const s = startSession(Date.now());
    await persistSafetySession({ ...s, status: 'sos' });
    await (TaskManager as unknown as { __fire: (name: string) => Promise<void> }).__fire(SAFETY_BACKGROUND_TASK);
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('sos');
  });

  it('reports NoData when nothing is persisted', async () => {
    registerSafetyBackgroundTask();
    const result = await (TaskManager as unknown as { __fire: (n: string) => Promise<SafetyTaskResult> }).__fire(SAFETY_BACKGROUND_TASK);
    expect(result).toBe(SafetyTaskResult.NoData);
  });

  it('reports NewData when it advances the session state', async () => {
    registerSafetyBackgroundTask();
    const t0 = Date.now() - CHECK_IN_INTERVAL_MIN * 60_000 - 30_000;
    await persistSafetySession({ ...startSession(t0), startedAt: t0, lastCheckInAt: t0 });
    const result = await (TaskManager as unknown as { __fire: (n: string) => Promise<SafetyTaskResult> }).__fire(SAFETY_BACKGROUND_TASK);
    expect(result).toBe(SafetyTaskResult.NewData);
  });

  it('tolerates a corrupt persisted blob without throwing (returns NoData)', async () => {
    registerSafetyBackgroundTask();
    // Plant an unparseable value directly through the store mock.
    await (SecureStore as unknown as { setItemAsync: (k: string, v: string) => Promise<void> })
      .setItemAsync('blockassist:safety-session:v1', '{not valid json');
    const result = await (TaskManager as unknown as { __fire: (n: string) => Promise<SafetyTaskResult> }).__fire(SAFETY_BACKGROUND_TASK);
    expect(result).toBe(SafetyTaskResult.NoData);
  });
});

describe('safeParseSession', () => {
  it('parses a valid session', () => {
    const raw = JSON.stringify({
      startedAt: 1, lastCheckInAt: 2, status: 'active',
      emergencyContacts: ['+15551112222'], tripNote: 'walk home',
    });
    const parsed = safeParseSession(raw);
    expect(parsed?.status).toBe('active');
    expect(parsed?.emergencyContacts).toEqual(['+15551112222']);
    expect(parsed?.tripNote).toBe('walk home');
  });

  it('rejects unknown status values', () => {
    const raw = JSON.stringify({
      startedAt: 1, lastCheckInAt: 2, status: 'gibberish', emergencyContacts: [],
    });
    expect(safeParseSession(raw)).toBeNull();
  });

  it('rejects non-numeric timestamps', () => {
    const raw = JSON.stringify({
      startedAt: '1', lastCheckInAt: 2, status: 'active', emergencyContacts: [],
    });
    expect(safeParseSession(raw)).toBeNull();
  });

  it('filters non-string emergency contacts', () => {
    const raw = JSON.stringify({
      startedAt: 1, lastCheckInAt: 2, status: 'active',
      emergencyContacts: ['+15551112222', 42, null, '+12025550000'],
    });
    const parsed = safeParseSession(raw);
    expect(parsed?.emergencyContacts).toEqual(['+15551112222', '+12025550000']);
  });

  it('returns null on garbage JSON', () => {
    expect(safeParseSession('{not valid')).toBeNull();
  });
});

describe('persist/load/clear roundtrip', () => {
  it('null when nothing stored', async () => {
    expect(await loadPersistedSafetySession()).toBeNull();
  });
  it('roundtrips a session', async () => {
    const s = startSession(Date.now(), ['+15551112222'], 'walk home');
    await persistSafetySession(s);
    expect(await loadPersistedSafetySession()).toEqual(s);
  });
  it('clear erases the entry', async () => {
    await persistSafetySession(startSession(Date.now()));
    await clearPersistedSafetySession();
    expect(await loadPersistedSafetySession()).toBeNull();
  });
});

describe('session start / end registration', () => {
  it('registers background fetch with the required options on start', async () => {
    await startSafetySession(Date.now());
    expect(await TaskManager.isTaskRegisteredAsync(SAFETY_BACKGROUND_TASK)).toBe(true);
    const tasks = await TaskManager.getRegisteredTasksAsync();
    expect(tasks).toEqual([
      expect.objectContaining({
        taskName: SAFETY_BACKGROUND_TASK,
        options: { minimumInterval: SAFETY_FETCH_MIN_INTERVAL_S, stopOnTerminate: false, startOnBoot: true },
      }),
    ]);
    expect(SAFETY_FETCH_MIN_INTERVAL_S).toBe(60);
  });

  it('requests notification permission and captures saved contacts on start', async () => {
    await saveEmergencyContacts([{ id: 'a', name: 'Ana', phone: '(702) 555-0101' }]);
    const s = await startSafetySession(1_000);
    expect(NotificationsMock.__permissionRequests()).toBe(1);
    expect(s.emergencyContacts).toEqual(['+17025550101']);
    expect((await loadPersistedSafetySession())?.emergencyContacts).toEqual(['+17025550101']);
  });

  it('writes the session with AFTER_FIRST_UNLOCK so the locked-phone task can read it', async () => {
    await startSafetySession(Date.now());
    expect(SecureStoreMock.__lastWriteOptions(SESSION_KEY)?.keychainAccessible).toBe(SecureStore.AFTER_FIRST_UNLOCK);
  });

  it('end clears storage and unregisters the task', async () => {
    await startSafetySession(Date.now());
    await endSafetySession();
    expect(await loadPersistedSafetySession()).toBeNull();
    expect(await TaskManager.isTaskRegisteredAsync(SAFETY_BACKGROUND_TASK)).toBe(false);
  });

  it('end is safe when nothing was registered', async () => {
    await expect(endSafetySession()).resolves.toBeUndefined();
  });
});

describe('race protection', () => {
  const base = (over: Partial<SafetySession> = {}): SafetySession => ({ ...startSession(1_000), ...over });

  it('canWrite refuses a cleared or replaced session', () => {
    const b = base();
    expect(canWrite(b, null, { ...b, status: 'late' })).toBe(false);
    expect(canWrite(b, base({ startedAt: 2_000 }), { ...b, status: 'late' })).toBe(false);
  });

  it('canWrite refuses to overwrite a newer check-in', () => {
    const b = base();
    const latest = checkIn(b, 5_000);
    expect(canWrite(b, latest, { ...b, status: 'late' })).toBe(false);
  });

  it('canWrite allows an unchanged base, and a fresh check-in over a concurrent escalation', () => {
    const b = base();
    expect(canWrite(b, b, { ...b, status: 'late' })).toBe(true);
    const escalated = { ...b, status: 'sos' as const, sosNotifiedAt: 3_000 };
    expect(canWrite(b, escalated, checkIn(b, 9_000))).toBe(true);
    expect(canWrite(b, escalated, { ...b, status: 'late' })).toBe(false);
  });

  it('a check-in that lands while the background tick is escalating wins', async () => {
    const t0 = Date.now() - OVERDUE_FOR_SOS_MS;
    await persistSafetySession(startSession(t0));
    const checkInAt = Date.now();
    NotificationsMock.__setScheduleHook(async () => {
      const current = await loadPersistedSafetySession();
      if (current) await persistSafetySession(checkIn(current, checkInAt));
    });
    const result = await runSafetyBackgroundTick();
    expect(result).toBe(SafetyTaskResult.NoData);
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('active');
    expect(after?.lastCheckInAt).toBe(checkInAt);
  });

  it('a session ended while the background tick runs is not resurrected', async () => {
    await persistSafetySession(startSession(Date.now() - OVERDUE_FOR_SOS_MS));
    NotificationsMock.__setScheduleHook(async () => {
      await clearPersistedSafetySession();
    });
    await runSafetyBackgroundTick();
    expect(await loadPersistedSafetySession()).toBeNull();
  });

  it('foreground tick after end returns null and writes nothing', async () => {
    await persistSafetySession(startSession(Date.now() - OVERDUE_FOR_SOS_MS));
    await endSafetySession();
    const r = await tickSafetySession();
    expect(r.session).toBeNull();
    expect(await loadPersistedSafetySession()).toBeNull();
  });
});

describe('SOS notification', () => {
  it('background transition to sos loads contacts and fires one local notification', async () => {
    await saveEmergencyContacts([{ id: 'a', name: 'Ana', phone: '+17025550101' }]);
    await persistSafetySession(startSession(Date.now() - OVERDUE_FOR_SOS_MS));
    await runSafetyBackgroundTick();
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('sos');
    expect(after?.emergencyContacts).toEqual(['+17025550101']);
    expect(after?.sosNotifiedAt).toBeTypeOf('number');
    const sent = NotificationsMock.__scheduled();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.content.body).toContain('Ana');
    expect(sent[0]?.content.body).toContain('NOT messaged');
  });

  it('does not re-notify on later ticks of the same SOS', async () => {
    await persistSafetySession(startSession(Date.now() - OVERDUE_FOR_SOS_MS));
    await runSafetyBackgroundTick();
    await runSafetyBackgroundTick();
    await tickSafetySession();
    expect(NotificationsMock.__scheduled()).toHaveLength(1);
  });

  it('manual SOS from the foreground fires the notification', async () => {
    await persistSafetySession(startSession(Date.now()));
    const r = await triggerSafetySos();
    expect(r.session?.status).toBe('sos');
    expect(NotificationsMock.__scheduled()).toHaveLength(1);
  });

  it('a check-in re-arms the notification for the next SOS', async () => {
    await persistSafetySession(startSession(Date.now()));
    await triggerSafetySos();
    const r = await checkInSafetySession();
    expect(r.session?.status).toBe('active');
    expect(r.session?.sosNotifiedAt).toBeUndefined();
    await triggerSafetySos();
    expect(NotificationsMock.__scheduled()).toHaveLength(2);
  });

  it('notifyEmergencyContacts never claims contacts were messaged', async () => {
    const r = await notifyEmergencyContacts([{ id: 'a', name: 'Ana', phone: '+17025550101' }]);
    expect(r).toEqual({ localNotificationScheduled: true, contactsMessaged: 0 });
  });

  it('a notification failure does not break the tick', async () => {
    NotificationsMock.__setFailSchedule(true);
    await persistSafetySession(startSession(Date.now() - OVERDUE_FOR_SOS_MS));
    expect(await runSafetyBackgroundTick()).toBe(SafetyTaskResult.NewData);
    expect((await loadPersistedSafetySession())?.status).toBe('sos');
  });
});
