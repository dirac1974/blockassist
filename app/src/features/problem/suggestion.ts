import type { Ride } from '@blockassist/core';
import { miles, type useT } from '@/i18n';

/** Why the app suggests an amount, in one sentence with the number from this ride. */
export function reasonFor(ride: Ride, ruleId: string, t: ReturnType<typeof useT<'problem'>>): string {
  if (ruleId === 'ended_short') return t('suggest.ended_short', { miles: miles(ride.endedMetersFromDropoff ?? 0) });
  if (ruleId === 'very_late') return t('suggest.very_late', { minutes: Math.round(((ride.arrivedAt ?? 0) - (ride.promisedPickupAt ?? 0)) / 60_000) });
  return t('suggest.never_started');
}
