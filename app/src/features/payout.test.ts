import type { Settlement } from '@blockassist/core';
import { expect, it } from 'vitest';
import { daysUntilPaid, PAID_AFTER_DAYS } from './payout';

const HOUR = 3_600_000;
const paid = (hours: number) => ({ endedAt: 1_000, settlement: { at: 1_000 + hours * HOUR } as Settlement });

it('says how long this ride did wait, also when the rule was another one', () => {
  expect(PAID_AFTER_DAYS).toBe(3);
  expect(daysUntilPaid(paid(24))).toBe(1); // paid before the rule changed
  expect(daysUntilPaid(paid(72))).toBe(3);
  expect(daysUntilPaid(paid(72.01))).toBe(3); // the payment can come a little later than the clock
  expect(daysUntilPaid(paid(71.99))).toBe(3);
  expect(daysUntilPaid(paid(2))).toBe(1); // never "0 days"
});
