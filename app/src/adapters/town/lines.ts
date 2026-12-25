import type { Cents } from '@blockassist/core';
import type { MoneyLine } from '../../ports';
import { freeCents, writeLine } from '../sim/ledger';
import { isOver } from './announced';
import { chainRide } from './view';
import type { Part } from './world';

/**
 * What happened with this person's dollars, told from the rides as the chain has them. The balance itself is read from
 * the chain, never added up from these lines.
 */
export function linesOf({ entries, added, town }: Pick<Part, 'entries' | 'added' | 'town'>): { lines: MoneyLine[]; free: Cents } {
  const offset = town?.screenOffset ?? 0;
  const found: Omit<MoneyLine, 'id'>[] = added.map(({ at, cents }) => ({ at: Math.floor(at / 1000) * 1000 + offset, // rides know whole seconds only
    kind: 'added', cents, rideId: null }));
  for (const entry of entries) {
    const chain = chainRide(entry);
    if (!chain) continue;
    const { id, side, announced: { settled } } = entry;
    if (side === 'rider') found.push({ at: chain.bookedAt * 1000 + offset, kind: 'held', cents: chain.fareCents, rideId: id });
    if (!isOver(chain) || !settled) continue;
    const at = chain.settledAt! * 1000 + offset;
    if (side === 'rider') found.push({ at, kind: 'returned', cents: settled.riderCents, rideId: id }, { at, kind: 'fare_paid', cents: settled.driverCents, rideId: id });
    else found.push({ at, kind: 'fare_earned', cents: settled.driverCents, rideId: id });
  }
  const lines: MoneyLine[] = [];
  for (const { at, kind, cents, rideId } of found.sort((a, b) => a.at - b.at)) writeLine(lines, kind, cents, at, rideId);
  return { lines, free: freeCents(lines) };
}
