// Integration: surge composition across LV-001 + LV-002 + LV-005.
// The matching engine ultimately applies the product:
//   effective = zone × eventFactor × nightFactor
// where eventFactor = 1 + 0.5*eventBoost.score and nightFactor = nightlifeBoostFor(now).

import { describe, it, expect } from 'vitest';
import { computeEventBoost, Event } from '../events';
import { zoneDemandMultiplier } from '../hot-zones';
import { nightlifeBoostFor } from '../night-mode';

// Instant at a Las Vegas wall-clock time (May 2026 = PDT, UTC-07:00). Explicit
// offset keeps night detection assertions independent of the machine TZ.
function vegasDate(day: number, hour: number, minute = 0): Date {
  const p = (n: number) => String(n).padStart(2, '0');
  return new Date(`2026-05-${p(day)}T${p(hour)}:${p(minute)}:00-07:00`);
}

const ALLEGIANT = { lat: 36.0908, lng: -115.1833 };
const BELLAGIO = { lat: 36.1147, lng: -115.1728 };
const DESERT = { lat: 36.5, lng: -115.5 };

const RAIDERS_NIGHT: Event = {
  id: 'evt-raiders',
  title: 'Raiders vs Chiefs',
  venue: 'Allegiant Stadium',
  startTime: '2026-05-25T22:00:00Z',
  endTime: '2026-05-26T01:00:00Z',
  location: ALLEGIANT,
  category: 'sports',
  expectedAttendance: 65_000,
};

describe('compound surge', () => {
  it('multiplier is 1 in the desert during the day with no events', () => {
    const t = vegasDate(25, 14);
    const zone = zoneDemandMultiplier(DESERT.lat, DESERT.lng);
    const evt = computeEventBoost(DESERT.lat, DESERT.lng, [RAIDERS_NIGHT], t);
    const night = nightlifeBoostFor(t);
    expect(zone * (1 + 0.5 * evt.score) * night).toBe(1);
  });

  it('at Allegiant during a Raiders night game, all three boosts compound', () => {
    // A real Las Vegas night instant (22:30 PDT), independent of the CI machine's TZ.
    const t = vegasDate(25, 22, 30);
    const zone = zoneDemandMultiplier(ALLEGIANT.lat, ALLEGIANT.lng);
    const evt = computeEventBoost(ALLEGIANT.lat, ALLEGIANT.lng, [{
      ...RAIDERS_NIGHT,
      startTime: vegasDate(25, 22).toISOString(),
      endTime: vegasDate(26, 1).toISOString(),
    }], t);
    const night = nightlifeBoostFor(t);
    const combined = zone * (1 + 0.5 * evt.score) * night;
    expect(zone).toBeGreaterThan(1);
    expect(evt.score).toBeGreaterThan(0);
    expect(night).toBeGreaterThan(1);
    expect(combined).toBeGreaterThan(zone);
    // Raw (uncapped) integration product. The matching engine wrapper caps
    // this at COMPOUND_SURGE_CAP (2.8×); see assistant-matching.test.ts.
    // Here we just sanity-bound the raw math at <3.5 to catch regressions
    // in any of the three contributing factors.
    expect(combined).toBeLessThan(3.5);
  });

  it('at Bellagio during the day with no event nearby, only zone surges', () => {
    const t = vegasDate(25, 14);
    const zone = zoneDemandMultiplier(BELLAGIO.lat, BELLAGIO.lng);
    const evt = computeEventBoost(BELLAGIO.lat, BELLAGIO.lng, [], t);
    const night = nightlifeBoostFor(t);
    const combined = zone * (1 + 0.5 * evt.score) * night;
    expect(combined).toBe(zone);
  });
});
