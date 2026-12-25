import { newRide, nextDeadline, step } from '../src';
import type { Driver, EpochMs, Place, PoolMember, Ride, RideEvent, RideState, Role } from '../src';

export const T0: EpochMs = 1_000_000_000;
export const SECOND = 1000;
export const HOUR = 3600 * SECOND;

const place = (id: string): Place => ({ id, name: id, detail: '', at: [-115.1, 36.1], kind: 'address' });

export const DRIVER: Driver = {
  id: 'sam', firstName: 'Sam', photo: null, ridesCompleted: 10, ridesAllGood: 10,
  car: { colorName: 'Blue', colorHex: '#00f', make: 'Toyota', model: 'Camry', plate: 'ABC 123', wheelchairReady: false },
};

export function booked(fareCents = 1420, now = T0): Ride {
  return newRide({
    id: 'ride-1', pickup: place('home'), dropoff: place('pharmacy'),
    route: { points: [], meters: 8000, seconds: 900, source: 'bundled' },
    quote: { id: 'q', formulaVersion: 1, totalCents: fareCents, lines: [{ kind: 'base', cents: fareCents }], meters: 8000, seconds: 900 },
    needs: { wheelchair: false, walker: false, doorHelp: false, serviceAnimal: false },
    rider: { id: 'rose', firstName: 'Rose', photo: null, ridesCompleted: 3, ridesAllGood: 3 },
  }, now);
}

export function must(ride: Ride, event: RideEvent, now: EpochMs): Ride {
  const result = step(ride, event, now);
  if (!result.ok) throw new Error(`${event.type} refused in ${ride.state}: ${result.error}`);
  return result.ride;
}

export const errorOf = (ride: Ride, event: RideEvent, now: EpochMs): string | null => {
  const result = step(ride, event, now);
  return result.ok ? null : result.error;
};

export const accepts = (now: EpochMs): RideEvent =>
  ({ type: 'driver_accepts', by: 'driver', driver: DRIVER, signWord: 'HERON', promisedPickupAt: now + 300 * SECOND });
export const reports = (by: Role = 'rider', more: Partial<Extract<RideEvent, { type: 'report' }>> = {}): RideEvent =>
  ({ type: 'report', by, kind: 'wrong_place', askedCents: 800, statement: 'Dropped too early', ...more });
export const seats = (n: number, from = 0): RideEvent =>
  ({ type: 'panel_seated', seats: Array.from({ length: n }, (_, i) => ({ reviewerId: `n${from + i}`, simulated: true })) });
export const votes = (i: number, choice: 0 | 2500 | 5000 | 7500 | 10000 | 'cannot_tell'): RideEvent =>
  ({ type: 'vote', reviewerId: `n${i}`, choice, reason: null });

/** From `panel` as rideIn gives it (reported at T0) to the moment a phase begins, with `n` people in the seats. */
export function panelIn(phase: 'seating' | 'voting', n = 5, ride: Ride = rideIn('panel')): Ride {
  const seating = must(ride, { type: 'tick' }, nextDeadline(ride)!);
  if (phase === 'seating') return seating;
  const chosen = must(seating, seats(n, 5 * seating.problem!.panel!.round), seating.stateDeadlineAt! - 1);
  return must(chosen, { type: 'tick' }, nextDeadline(chosen)!);
}

/** When the first panel is drawn, when its votes start and end, and the same for the second one, in hours after the report. */
export const AT = { draw: 25, votes: 37, votesEnd: 85, redraw: 92, votesAgain: 104, votesAgainEnd: 152, last: 7 * 24 };

export const STATES: RideState[] = ['searching', 'on_the_way', 'arrived', 'in_trip', 'ended', 'agreeing', 'panel', 'safety_hold', 'settled', 'cancelled'];

/** A ride that entered `state` at exactly `at`. */
export function rideIn(state: RideState, at: EpochMs = T0, fareCents = 1420): Ride {
  const start = booked(fareCents, at);
  if (state === 'searching') return start;
  if (state === 'cancelled') return must(start, { type: 'cancel', by: 'rider' }, at);
  const path: [RideState, RideEvent][] = [
    ['on_the_way', accepts(at)],
    ['arrived', { type: 'driver_arrives', by: 'driver' }],
    ['in_trip', { type: 'pin_tried', by: 'driver', matches: true }],
    ['ended', { type: 'end', by: 'driver', metersFromDropoff: 20 }],
    ['agreeing', reports('rider', { askedCents: 1 })],
    ['panel', { type: 'ask_panel', by: 'rider' }],
  ];
  let ride = start;
  for (const [reached, event] of path) {
    ride = must(ride, event, at);
    if (reached === state) return ride;
    if (reached === 'on_the_way' && state === 'safety_hold') return must(ride, { type: 'safety_report', by: 'rider' }, at);
    if (reached === 'ended' && state === 'settled') return must(ride, { type: 'all_good', by: 'rider' }, at);
  }
  throw new Error(state);
}

export const member = (id: string, more: Partial<PoolMember> = {}): PoolMember => ({
  id, roles: ['rider'], identityChecked: true, accountAgeDays: 100, completedRides: 10,
  openSeats: 0, seatsLast30Days: 0, resting: false, staff: false, ...more,
});

/** `riders` riders and `drivers` drivers, ids r0.. and d0.. */
export const poolOf = (riders: number, drivers: number): PoolMember[] => [
  ...Array.from({ length: riders }, (_, i) => member(`r${i}`)),
  ...Array.from({ length: drivers }, (_, i) => member(`d${i}`, { roles: ['driver'] })),
];
