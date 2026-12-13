import { DISPUTE_RESPONSE_WINDOW_SECS } from '@blockassist/sdk';

// One open dispute as the console sees it, from the Supabase mirror or an on-chain scan.
// Times are unix seconds; evidence hashes are lowercase hex or null when not submitted.
export interface CaseSummary {
  escrow: string;
  orderUuid: string | null;
  customer: string;
  assistant: string;
  opener: string;
  amountBase: bigint | null;
  bondBase: bigint | null;
  disputedAt: number | null;
  openedAt: number;
  evidenceDeadline: number;
  rulingDeadline: number;
  customerEvidence: string | null;
  assistantEvidence: string | null;
  source: 'supabase' | 'chain';
}

export type SlaPhase = 'evidence' | 'ready' | 'urgent' | 'elapsed';

export interface Sla {
  phase: SlaPhase;
  bothSubmitted: boolean;
  // Seconds until the ruling deadline (negative once elapsed).
  rulingIn: number;
  evidenceIn: number;
  // Earliest time a ruling is allowed on-chain.
  rulableFrom: number;
}

export const URGENT_SECS = 24 * 60 * 60;

// escrow.disputed_at + DISPUTE_RESPONSE_WINDOW_SECS: after this, anyone can crank escrow
// expire_dispute and the customer is refunded without a ruling.
export const rulingDeadlineFromDisputedAt = (disputedAt: number): number => disputedAt + DISPUTE_RESPONSE_WINDOW_SECS;

export function sla(c: CaseSummary, now: number): Sla {
  const bothSubmitted = c.customerEvidence !== null && c.assistantEvidence !== null;
  const rulingIn = c.rulingDeadline - now;
  const evidenceIn = c.evidenceDeadline - now;
  const rulableFrom = bothSubmitted ? c.openedAt : c.evidenceDeadline;
  let phase: SlaPhase;
  if (rulingIn <= 0) phase = 'elapsed';
  else if (evidenceIn > 0 && !bothSubmitted) phase = 'evidence';
  else if (rulingIn <= URGENT_SECS) phase = 'urgent';
  else phase = 'ready';
  return { phase, bothSubmitted, rulingIn, evidenceIn, rulableFrom };
}

export type SortKey = 'rulingDeadline' | 'evidenceDeadline' | 'amount' | 'openedAt';
export type SortDir = 'asc' | 'desc';

function key(c: CaseSummary, k: SortKey): number | bigint {
  switch (k) {
    case 'rulingDeadline':
      return c.rulingDeadline;
    case 'evidenceDeadline':
      return c.evidenceDeadline;
    case 'openedAt':
      return c.openedAt;
    case 'amount':
      return c.amountBase ?? -1n;
  }
}

// Stable sort; ties break on ruling deadline then escrow address so the order never flickers.
export function sortCases(cases: readonly CaseSummary[], k: SortKey = 'rulingDeadline', dir: SortDir = 'asc'): CaseSummary[] {
  const sign = dir === 'asc' ? 1 : -1;
  const cmp = (a: number | bigint, b: number | bigint): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...cases].sort(
    (a, b) =>
      sign * cmp(key(a, k), key(b, k)) || cmp(a.rulingDeadline, b.rulingDeadline) || a.escrow.localeCompare(b.escrow),
  );
}
