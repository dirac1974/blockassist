import { clockMs, type Ride } from '@blockassist/core';

const DAY = 86_400_000;

/** How long the driver waits for the fare when nobody says anything. The sentences about it are in whole days. */
export const PAID_AFTER_DAYS = clockMs('payoutAfterEndedByPerson') / DAY;

/** How long this driver did wait. An old ride was paid by the rule of its time, so today's rule cannot tell. */
export const daysUntilPaid = ({ endedAt, settlement }: Pick<Ride, 'endedAt' | 'settlement'>): number =>
  (endedAt === null || !settlement ? PAID_AFTER_DAYS : Math.max(1, Math.round((settlement.at - endedAt) / DAY)));
