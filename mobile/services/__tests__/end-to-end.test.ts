// TEST-001b: integration test exercising the full surge pipeline against
// real seed data + the 2.8× cap, the venue-tag filter, and the safety
// background tick that picks up persisted state.

import { beforeEach, describe, expect, it } from 'vitest';
import * as TaskManager from 'expo-task-manager';
import * as SecureStore from 'expo-secure-store';
import { Event } from '../events';
import { COMPOUND_SURGE_CAP, computeAssistantMatching } from '../assistant-matching';
import { HOT_ZONES } from '../hot-zones';
import { CHECK_IN_INTERVAL_MIN, SOS_AUTO_TRIGGER_MIN, startSession } from '../night-mode';
import {
  SAFETY_BACKGROUND_TASK,
  loadPersistedSafetySession,
  persistSafetySession,
  registerSafetyBackgroundTask,
} from '../safety-background';
import { destinationsByTag } from '../tourist-mode';

// Instant at a Las Vegas wall-clock time (May 2026 = PDT, UTC-07:00). Explicit
// offset makes the pipeline's night-boost deterministic across CI timezones.
function vegasDate(day: number, hour: number, minute = 0): Date {
  const p = (n: number) => String(n).padStart(2, '0');
  return new Date(`2026-05-${p(day)}T${p(hour)}:${p(minute)}:00-07:00`);
}

const RAIDERS_NIGHT: Event = {
  id: 'raiders',
  title: 'Raiders',
  venue: 'Allegiant Stadium',
  startTime: vegasDate(25, 22).toISOString(),
  endTime: vegasDate(26, 1).toISOString(),
  location: { lat: 36.0908, lng: -115.1833 },
  category: 'sports',
  expectedAttendance: 65_000,
};

beforeEach(() => {
  (TaskManager as unknown as { __reset: () => void }).__reset();
  (SecureStore as unknown as { __reset: () => void }).__reset();
});

describe('e2e: surge pipeline respects the 2.8× cap', () => {
  it('Allegiant on Raiders night: cap actually binds (raw > cap → effective = cap)', () => {
    const r = computeAssistantMatching({
      userLat: 36.0908,
      userLng: -115.1833,
      events: [RAIDERS_NIGHT],
      now: vegasDate(25, 22, 30),
    });
    // This scenario is deliberately chosen to blow past the cap: zone 1.6 ×
    // event factor (~1.37) × night 1.4 ≈ 3.06 > 2.8. Assert the cap binds
    // directly rather than an if/else that passes either way.
    expect(r.rawSurge).toBeGreaterThan(COMPOUND_SURGE_CAP);
    expect(r.capped).toBe(true);
    expect(r.effectiveSurge).toBe(COMPOUND_SURGE_CAP);
  });

  it('Strip + Bellagio midday with no events: cap is a no-op', () => {
    const r = computeAssistantMatching({
      userLat: 36.1147,
      userLng: -115.1728,
      events: [],
      now: vegasDate(25, 14),
    });
    expect(r.capped).toBe(false);
    expect(r.effectiveSurge).toBe(r.rawSurge);
  });
});

describe('e2e: venue-tag filter intersects with hot zones', () => {
  it('every 24-hour destination with known coordinates falls inside at least one hot-zone polygon', () => {
    const open24 = destinationsByTag(['24-hour']);
    expect(open24.length).toBeGreaterThan(0);
    const withCoords = open24.filter((d) => d.approxLocation);
    // There is at least one geocoded 24-hour destination to actually check.
    expect(withCoords.length).toBeGreaterThan(0);
    for (const d of withCoords) {
      const insideAny = HOT_ZONES.some((z) =>
        pointInPoly(d.approxLocation!.lat, d.approxLocation!.lng, z.polygon),
      );
      expect(insideAny, `${d.name} should sit inside a hot zone`).toBe(true);
    }
  });
});

describe('e2e: safety background tick reads the persisted session and escalates', () => {
  it('full loop: persist → fire task → reload → status escalated', async () => {
    registerSafetyBackgroundTask();
    const t0 = Date.now() - (CHECK_IN_INTERVAL_MIN + SOS_AUTO_TRIGGER_MIN) * 60_000 - 5_000;
    await persistSafetySession({ ...startSession(t0), startedAt: t0, lastCheckInAt: t0 });

    // Before firing: the persisted status is 'active'.
    const before = await loadPersistedSafetySession();
    expect(before?.status).toBe('active');

    // Fire the background task.
    await (TaskManager as unknown as { __fire: (name: string) => Promise<void> }).__fire(SAFETY_BACKGROUND_TASK);

    // After firing: status escalates to 'sos' since both windows passed.
    const after = await loadPersistedSafetySession();
    expect(after?.status).toBe('sos');
  });
});

// Tiny in-test pip helper duplicated to avoid importing the implementation
// directly (ensures the integration test relies only on the public seed
// data shape).
function pointInPoly(lat: number, lng: number, polygon: Array<{ lat: number; lng: number }>): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i]!.lng, yi = polygon[i]!.lat;
    const xj = polygon[j]!.lng, yj = polygon[j]!.lat;
    const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}
