export const USDC_DECIMALS = 6;
const SCALE = 10n ** BigInt(USDC_DECIMALS);
const USD_RE = /^(-)?(\d+)(?:\.(\d{0,6}))?$/;

export type UsdcBase = bigint;

// "12.34" / "12" / 12 -> 12_340_000n. Rejects more than 6 decimal places and non-integral numbers.
export function usdToBase(usd: string | number): UsdcBase {
  let s: string;
  if (typeof usd === 'number') {
    if (!Number.isSafeInteger(usd)) {
      throw new Error(`usdToBase: pass fractional amounts as a string, got ${usd}`);
    }
    s = String(usd);
  } else {
    s = usd.trim();
  }
  const m = USD_RE.exec(s);
  if (!m) throw new Error(`usdToBase: invalid USD amount "${usd}" (max 6 decimals)`);
  const [, neg, whole, frac = ''] = m;
  const base = BigInt(whole) * SCALE + BigInt(frac.padEnd(USDC_DECIMALS, '0'));
  return neg ? -base : base;
}

// 12_340_000n -> "12.34"; minDecimals pads (default 2, so 12_000_000n -> "12.00").
export function baseToUsd(base: UsdcBase, minDecimals = 2): string {
  if (minDecimals < 0 || minDecimals > USDC_DECIMALS) throw new Error('baseToUsd: minDecimals must be 0..6');
  const neg = base < 0n;
  const abs = neg ? -base : base;
  const whole = abs / SCALE;
  let frac = (abs % SCALE).toString().padStart(USDC_DECIMALS, '0').replace(/0+$/, '');
  if (frac.length < minDecimals) frac = frac.padEnd(minDecimals, '0');
  return `${neg ? '-' : ''}${whole.toString()}${frac ? `.${frac}` : ''}`;
}

export const U64_MAX: bigint = (1n << 64n) - 1n;

export function assertU64(value: bigint, what = 'amount'): bigint {
  if (value < 0n || value > U64_MAX) throw new Error(`${what} out of u64 range: ${value}`);
  return value;
}
