import type { Cents, Ride } from '@blockassist/core';
import { daysFrom } from '../../i18n/format';
import { underWay } from './underWay';

/** What a finished ride brings the driver, or null while a problem keeps the amount open. */
export function earned(ride: Ride): Cents | null {
  if (ride.settlement) return ride.settlement.driverCents;
  return ride.state === 'ended' ? ride.quote.totalCents : null;
}

export function today(rides: readonly Ride[], now: number): { cents: Cents; count: number } {
  const paid = rides.filter((r) => r.endedAt !== null && daysFrom(r.endedAt, now) === 0).map(earned).filter((c): c is Cents => c !== null);
  return { cents: paid.reduce((a, b) => a + b, 0), count: paid.length };
}

const HELD = ['agreeing', 'panel', 'safety_hold'];

export interface Sorted { arriving: Ride[]; held: Ride[]; past: Ride[] }

/** Rides under way are on the Drive page, not here. */
export function sortRides(rides: readonly Ride[]): Sorted {
  return {
    arriving: rides.filter((r) => r.state === 'ended').sort((a, b) => a.stateDeadlineAt! - b.stateDeadlineAt!),
    held: rides.filter((r) => HELD.includes(r.state) && !underWay(r)),
    past: rides.filter((r) => r.settlement !== null),
  };
}
