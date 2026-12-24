import type { Cents, EpochMs, Ride } from '@blockassist/core';
import type { MoneyLine } from '../../ports';

export const START_CENTS: Cents = 100_00;

type Ways = Record<MoneyLine['kind'], number>;
const FREE: Ways = { added: 1, held: -1, returned: 1, fare_paid: 0, fare_earned: 1 };
const HELD: Ways = { added: 0, held: 1, returned: -1, fare_paid: -1, fare_earned: 0 };
const total = (lines: readonly MoneyLine[], ways: Ways): Cents => lines.reduce((sum, l) => sum + ways[l.kind] * l.cents, 0);

export const freeCents = (lines: readonly MoneyLine[]): Cents => total(lines, FREE);
export const heldCents = (lines: readonly MoneyLine[]): Cents => total(lines, HELD);

export function writeLine(lines: MoneyLine[], kind: MoneyLine['kind'], cents: Cents, at: EpochMs, rideId: string | null = null): void {
  if (cents > 0) lines.push({ id: `money-${lines.length + 1}`, at, kind, cents, rideId });
}

/** The fare leaves "held" when a ride is settled, however that happened. On a safety hold there is no settlement. */
export function writeSettlement(lines: MoneyLine[], { id, settlement }: Ride, side: string): void {
  if (!settlement) return;
  const { at, refundCents, driverCents } = settlement;
  if (side === 'rider') {
    writeLine(lines, 'returned', refundCents, at, id);
    writeLine(lines, 'fare_paid', driverCents, at, id);
  } else if (side === 'driver') {
    writeLine(lines, 'fare_earned', driverCents, at, id);
  }
}

/** For rides from before there was money: the lines they would have made, and enough at the start to pay for them. */
export function linesFor(entries: readonly { side: string; ride: Ride }[], now: EpochMs): MoneyLine[] {
  const later: MoneyLine[] = [];
  for (const { side, ride } of entries) {
    if (side === 'rider') writeLine(later, 'held', ride.quote.totalCents, ride.bookedAt, ride.id);
    writeSettlement(later, ride, side);
  }
  later.sort((a, b) => a.at - b.at);
  const lowest = Math.min(0, ...later.map((_, i) => freeCents(later.slice(0, i + 1))));
  const lines: MoneyLine[] = [];
  writeLine(lines, 'added', Math.max(1, Math.ceil(-lowest / START_CENTS)) * START_CENTS, later[0]?.at ?? now);
  for (const { kind, cents, at, rideId } of later) writeLine(lines, kind, cents, at, rideId);
  return lines;
}
