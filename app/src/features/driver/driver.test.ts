import { describe, expect, it } from 'vitest';
import type { Place, Ride } from '@blockassist/core';
import { areaOf, destinationBefore } from './areas';
import { earned, sortRides, today } from './money';
import { signName } from './signName';
import { inTheCar } from './underWay';

const say = ((key: string) => key) as never;
const place = (kind: Place['kind']): Place => ({ id: 'p', kind, name: '418 Maple Street', detail: 'Unit 2', at: [-115.2, 36.15] });

describe('before the driver accepts', () => {
  it('names a private destination only by its area, on the map too', () => {
    for (const kind of ['home', 'saved', 'address', 'pin'] as const) {
      const shown = destinationBefore(place(kind), say);
      expect(JSON.stringify(shown)).not.toMatch(/Maple|Unit|115\.2,36\.15/);
      expect(shown.name).toBe(areaOf(place(kind).at).key);
    }
    expect(destinationBefore(place('medical'), say).name).toBe('418 Maple Street');
  });

  it('puts well-known places in the area people would say', () => {
    const at = (lng: number, lat: number) => areaOf([lng, lat]).key;
    expect(at(-115.17657, 36.11229)).toBe('area.strip'); // Bellagio
    expect(at(-115.14358, 36.1705)).toBe('area.downtown'); // Fremont Street
    expect(at(-115.14982, 36.08548)).toBe('area.airport');
    expect(at(-115.02993, 36.07274)).toBe('area.henderson'); // Henderson Hospital
    expect(at(-115.317, 36.1812)).toBe('area.summerlin'); // Summerlin Hospital
    expect(at(-115.09404, 36.28563)).toBe('area.north'); // VA Medical Center
  });
});

describe('map signs', () => {
  it('shorten a long name at a comma or between words', () => {
    expect(signName('Bellagio')).toBe('Bellagio');
    expect(signName('Whole Foods, Town Square')).toBe('Whole Foods');
    expect(signName('Clark County Government Center')).toBe('Clark County…');
  });
});

describe('earnings', () => {
  const now = new Date(2026, 11, 23, 15).getTime();
  const ride = (state: Ride['state'], more: Partial<Ride> = {}) => ({ state, endedAt: now - 1000, settlement: null, stateDeadlineAt: now, quote: { totalCents: 1000 }, ...more }) as Ride;
  const paid = ride('settled', { settlement: { driverCents: 750 } as Ride['settlement'] });
  const cancelled = ride('cancelled', { endedAt: null, settlement: { driverCents: 0 } as Ride['settlement'] });

  it('counts no amount that may still change', () => {
    expect(earned(ride('ended'))).toBe(1000);
    expect(earned(paid)).toBe(750);
    for (const state of ['agreeing', 'panel', 'safety_hold'] as const) expect(earned(ride(state))).toBeNull();
    expect(today([ride('ended'), paid, ride('agreeing'), cancelled, ride('ended', { endedAt: now - 86_400_000 })], now)).toEqual({ cents: 1750, count: 2 });
  });

  it('puts every finished ride in exactly one list', () => {
    const { arriving, held, past } = sortRides([ride('ended'), paid, ride('agreeing'), ride('panel'), ride('safety_hold'), cancelled, ride('in_trip')]);
    expect([arriving.length, held.length, past.length]).toEqual([1, 3, 2]);
  });

  it('keeps a trip on the Drive page after the driver reported it, until it has ended', () => {
    const reported = ride('safety_hold', { endedAt: null, held: { from: 'in_trip', at: now, by: 'driver' } });
    expect(inTheCar(reported)).toBe(true);
    expect(sortRides([reported]).held).toEqual([]);
    expect(sortRides([{ ...reported, endedAt: now }]).held).toHaveLength(1);
  });
});
