import type { Ride } from '@blockassist/core';
import type { MoneyLine } from '../../ports';

/** What a line does to the money that can be spent. Paying a driver does nothing to it: that money was set aside before. */
export const change = ({ kind, cents }: MoneyLine): number => (kind === 'fare_paid' ? 0 : kind === 'held' ? -cents : cents);

/** The fares that stay where they are after a safety report, as far as this person is told of it. */
export const onHold = (rides: Ride[]): number => rides.filter((r) => r.state === 'safety_hold').reduce((sum, r) => sum + r.quote.totalCents, 0);

const AMOUNTS = [2000, 5000, 10000] as const;
const STEP = 5000;

/** Round amounts to add. With something missing, only those that are enough. */
export function amounts(missing = 0): number[] {
  const enough = AMOUNTS.filter((cents) => cents >= missing);
  return enough.length ? enough : [Math.ceil(missing / STEP) * STEP];
}
