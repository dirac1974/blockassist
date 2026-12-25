import { RULES, type Ride } from '@blockassist/core';
import { miles, type useT } from '@/i18n';

/** Why the app suggests an amount, in one sentence with the number from this ride. */
export function reasonFor(ride: Ride, ruleId: string, t: ReturnType<typeof useT<'problem'>>): string {
  if (ruleId === 'ended_short') return t('suggest.ended_short', { miles: miles(ride.endedMetersFromDropoff ?? 0) });
  if (ruleId === 'very_late') return t('suggest.very_late', { minutes: Math.round(((ride.arrivedAt ?? 0) - (ride.promisedPickupAt ?? 0)) / 60_000) });
  return t('suggest.never_started');
}

/** What the phones measured about the thing that was reported, or null when they cannot know. */
export function phoneFact(ride: Ride, t: ReturnType<typeof useT<'problem'>>): string | null {
  const { problem, endedMetersFromDropoff: missing, arrivedAt, promisedPickupAt } = ride;
  if (problem?.kind === 'wrong_place' && missing !== null) {
    return missing > RULES.suggestions.shortDropoffMeters ? t('result.factShort', { miles: miles(missing) }) : t('result.factPlace');
  }
  if (problem?.kind === 'very_late' && problem.reportedBy === 'rider' && arrivedAt !== null && promisedPickupAt !== null) {
    const count = Math.round((arrivedAt - promisedPickupAt) / 60_000);
    return count > 0 ? t('result.factLate', { count }) : t('result.factOnTime');
  }
  return null;
}
