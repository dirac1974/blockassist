import { RULES } from './rules';
import type { FareQuote } from './types';

const MILLIMETERS_PER_MILE = 1_609_344;

// Whole numbers only, half rounds up, so every platform gets the same cent.
const divideRounded = (top: number, bottom: number): number => Math.floor((2 * top + bottom) / (2 * bottom));

function wholeMeasure(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError(`Not a valid ${name}: ${value}`);
  return Math.round(value);
}

/** The lines always add up to the total. "rounding" can be negative; "maximum" always is. */
export function quoteFare(input: { id: string; meters: number; seconds: number }): FareQuote {
  const rules = RULES.fare;
  const meters = wholeMeasure(input.meters, 'distance');
  const seconds = wholeMeasure(input.seconds, 'time');

  const distance = divideRounded(meters * 1000 * rules.perMileCents, MILLIMETERS_PER_MILE);
  const time = divideRounded(seconds * rules.perMinuteCents, 60);
  const metered = rules.baseCents + distance + time;
  const minimum = Math.max(0, rules.minimumCents - metered);
  const rounded = divideRounded(metered + minimum, rules.roundToCents) * rules.roundToCents;
  const totalCents = Math.min(rounded, rules.maximumCents);
  const rounding = rounded - metered - minimum;

  const lines: FareQuote['lines'] = [
    { kind: 'base', cents: rules.baseCents },
    { kind: 'distance', cents: distance },
    { kind: 'time', cents: time },
  ];
  if (minimum > 0) lines.push({ kind: 'minimum', cents: minimum });
  if (rounding !== 0) lines.push({ kind: 'rounding', cents: rounding });
  if (totalCents < rounded) lines.push({ kind: 'maximum', cents: totalCents - rounded });
  return { id: input.id, formulaVersion: rules.formulaVersion, totalCents, lines, meters, seconds };
}
