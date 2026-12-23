import { RULES } from './rules';
import type { Bps, Cents } from './types';

const UNITS_PER_CENT = 10_000n;

export const isCents = (value: number, max: number = Number.MAX_SAFE_INTEGER): boolean =>
  Number.isSafeInteger(value) && value >= 0 && value <= max;

function requireCents(value: number, max?: number): void {
  if (!isCents(value, max)) throw new RangeError(`Not a valid amount in cents: ${value}`);
}

/** "$14.20". With `short`, whole dollars lose the cents: "$8". */
export function formatUsd(cents: Cents, options: { short?: boolean } = {}): string {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`Not a valid amount in cents: ${cents}`);
  const size = Math.abs(cents);
  // Written by hand: Intl is not the same on every phone's JavaScript engine.
  const dollars = String(Math.floor(size / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
  const rest = size % 100;
  const tail = options.short && rest === 0 ? '' : `.${String(rest).padStart(2, '0')}`;
  return `${cents < 0 ? '-' : ''}$${dollars}${tail}`;
}

/** The rider's share, rounded up to a whole cent and never more than the fare. */
export function refundFor(fareCents: Cents, bps: Bps): Cents {
  requireCents(fareCents);
  if (!isCents(bps, 10_000)) throw new RangeError(`Not a valid share: ${bps}`);
  return Math.min(fareCents, Number((BigInt(fareCents) * BigInt(bps) + 9_999n) / 10_000n));
}

export interface FareSplit { refundCents: Cents; driverCents: Cents }

export function splitFare(fareCents: Cents, refundCents: Cents): FareSplit {
  requireCents(fareCents);
  requireCents(refundCents, fareCents);
  return { refundCents, driverCents: fareCents - refundCents };
}

export interface ChoiceAmount extends FareSplit { bps: Bps }

/** What each of the five answers means in dollars for this fare, from "nothing back" to "all back". */
export const choiceAmounts = (fareCents: Cents): ChoiceAmount[] =>
  RULES.panel.choicesBps.map((bps) => ({ bps, ...splitFare(fareCents, refundFor(fareCents, bps)) }));

export function toBaseUnits(cents: Cents): bigint {
  requireCents(cents);
  return BigInt(cents) * UNITS_PER_CENT;
}

/** Throws on a fraction of a cent or on an amount too large to be exact: money is never rounded silently. */
export function fromBaseUnits(units: bigint): Cents {
  const cents = Number(units / UNITS_PER_CENT);
  if (units % UNITS_PER_CENT !== 0n) throw new RangeError(`Not a whole number of cents: ${units}`);
  requireCents(cents);
  return cents;
}
