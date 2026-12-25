import { baseToUsd, usdToBase } from '@blockassist/sdk';

// USD cents <-> USDC base units. USDC has 6 decimals, so 1 cent = 10_000 base
// units. Integers only: amounts on chain are u64, never floats.

export const USDC_DECIMALS = 6;
export const BASE_UNITS_PER_CENT = 10_000n;

export function centsToUsdcBase(cents: number): bigint {
  if (!Number.isSafeInteger(cents)) throw new RangeError(`cents must be a safe integer, got ${cents}`);
  if (cents < 0) throw new RangeError(`cents must be >= 0, got ${cents}`);
  return BigInt(cents) * BASE_UNITS_PER_CENT;
}

/** Exact inverse; rejects base amounts that are not a whole number of cents. */
export function usdcBaseToCents(base: bigint): number {
  if (base < 0n) throw new RangeError(`base units must be >= 0, got ${base}`);
  if (base % BASE_UNITS_PER_CENT !== 0n) {
    throw new RangeError(`${base} base units is not a whole number of cents`);
  }
  const cents = base / BASE_UNITS_PER_CENT;
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${base} base units overflows a safe integer`);
  return Number(cents);
}

// UI amounts: typed text -> base units through the SDK parser (string math, no floats).
export const MAX_ORDER_USDC_BASE = 100_000_000_000n; // $100,000 sanity cap

export function parseUsdInput(raw: string, max: bigint = MAX_ORDER_USDC_BASE): bigint | null {
  const s = raw.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(s)) return null;
  const base = usdToBase(s);
  return base > 0n && base <= max ? base : null;
}

export function formatUsdcBase(base: bigint): string {
  return `$${baseToUsd(base)} USDC`;
}
