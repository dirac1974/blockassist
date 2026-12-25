import { clockMs } from '@blockassist/core';

/** How long the driver waits for the fare when nobody says anything. The sentences about it are in whole days. */
export const PAID_AFTER_DAYS = clockMs('payoutAfterEndedByPerson') / 86_400_000;
