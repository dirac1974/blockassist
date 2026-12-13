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
