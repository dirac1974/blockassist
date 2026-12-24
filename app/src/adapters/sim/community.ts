import { RULES } from '@blockassist/core';
import type { ReviewDesk } from '../../ports';
import type { Resolved } from './world';

const HOUR = 3_600_000;

/**
 * Invented results from before the first practice ride, so the page is not empty. `community().simulated` is always
 * true and the page says so. Hours until solved, and the share of the fare that went back. A first panel decides 37 to
 * 85 hours after the report, a second one 104 to 152.
 */
export const SEED_HISTORY: readonly Resolved[] = [
  ...[0.4, 0.7, 1.1, 1.5, 2, 2.2, 3, 3.4, 4.1, 5, 5.5, 6.3, 7, 8.2, 9, 11, 12.5, 14, 16, 19, 21, 22.5].map((hours, i) => solved('agreed', hours, [1000, 2500, 2500, 5000, 3000][i % 5]!)),
  ...[39, 41, 42, 44, 46, 48, 51, 53, 57, 62, 68, 74, 112, 121].map((hours, i) => solved('panel', hours, [2500, 0, 2500, 5000, 0, 2500, 10000, 5000, 0, 2500, 7500, 2500, 0, 5000][i]!)),
];

function solved(how: Resolved['how'], hours: number, bps: number): Resolved {
  return { how, hours, bps };
}

export const hoursBetween = (from: number, to: number): number => Math.round(((to - from) / HOUR) * 100) / 100;

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** Results are counted at the nearest of the five answers, because a middle of two answers can fall between them. */
export function communityTotals(own: readonly Resolved[]): ReturnType<ReviewDesk['community']> {
  const all = [...SEED_HISTORY, ...own];
  const panels = all.filter((r) => r.how === 'panel');
  const withoutNeighbors = all.filter((r) => r.how === 'agreed' || r.how === 'conceded');
  const nearest = (bps: number) => RULES.panel.choicesBps.reduce((a, b) => (Math.abs(b - bps) <= Math.abs(a - bps) ? b : a));
  return {
    panels: panels.length,
    medianHours: Math.round(median(panels.map((r) => r.hours)) * 10) / 10,
    agreedShare: withoutNeighbors.length / all.length,
    outcomes: RULES.panel.choicesBps.map((bps) => ({ bps, count: panels.filter((r) => nearest(r.bps) === bps).length })),
    simulated: true,
  };
}
