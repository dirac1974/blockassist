import type { Ride } from '@blockassist/core';
import type { MoneyLine } from '../../ports';

/** What a line does to the money that can be spent. Paying a driver does nothing to it: that money was set aside before. */
export const change = ({ kind, cents }: MoneyLine): number => (kind === 'fare_paid' ? 0 : kind === 'held' ? -cents : cents);

const AMOUNTS = [2000, 5000, 10000] as const;
const STEP = 5000;

/** Round amounts to add. With something missing, only those that are enough. */
export function amounts(missing = 0): number[] {
  const enough = AMOUNTS.filter((cents) => cents >= missing);
  return enough.length ? enough : [Math.ceil(missing / STEP) * STEP];
}
