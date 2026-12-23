import { refundFor } from './money';
import { RULES } from './rules';
import type { Bps, Cents, Ride } from './types';

// The rules table states these two limits in words only.
const SHORT_DROPOFF_METERS = 500;
const VERY_LATE_MS = 15 * 60 * 1000;
const VERY_LATE_BPS = 2500;

export type SuggestionRule = 'never_started' | 'ended_short' | 'very_late';
export interface Suggestion { ruleId: SuggestionRule; refundCents: Cents }

type TripFacts = Pick<Ride, 'quote' | 'route' | 'startedAt' | 'endedAt' | 'endedMetersFromDropoff' | 'arrivedAt' | 'promisedPickupAt'>;

/**
 * The first rule that matches, in table order. Only ever a suggestion: phone locations can be wrong or faked, so
 * nothing here may settle money. Lateness counts to the driver's arrival, not the start, because a rider who needs
 * time to reach the car does not make the driver late.
 */
export function suggestRefund(facts: TripFacts): Suggestion | null {
  const suggest = (ruleId: SuggestionRule, bps: Bps): Suggestion =>
    ({ ruleId, refundCents: refundFor(facts.quote.totalCents, bps) });

  if (facts.startedAt === null && facts.endedAt !== null) return suggest('never_started', 10_000);

  const missing = facts.endedMetersFromDropoff;
  if (missing !== null && missing > SHORT_DROPOFF_METERS) return suggest('ended_short', shareRoundedUp(missing, facts.route.meters));

  if (facts.arrivedAt !== null && facts.promisedPickupAt !== null && facts.arrivedAt - facts.promisedPickupAt > VERY_LATE_MS) {
    return suggest('very_late', VERY_LATE_BPS);
  }
  return null;
}

function shareRoundedUp(missingMeters: number, plannedMeters: number): Bps {
  const missing = Math.min(missingMeters, plannedMeters);
  return Math.min(...RULES.panel.choicesBps.filter((bps) => bps * plannedMeters >= missing * 10_000 && bps > 0));
}
