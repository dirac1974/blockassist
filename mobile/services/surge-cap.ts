// Single home for the compound surge cap so services/events.ts and
// services/assistant-matching.ts share it without a circular import.
// Rationale and ratification notes: services/assistant-matching.ts.
export const COMPOUND_SURGE_CAP = 2.8;

export function capSurge(multiplier: number, cap: number = COMPOUND_SURGE_CAP): number {
  return Math.min(cap, multiplier);
}
