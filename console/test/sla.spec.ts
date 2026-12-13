// @vitest-environment node
import { DISPUTE_RESPONSE_WINDOW_SECS, EVIDENCE_WINDOW_SECS } from '@blockassist/sdk';
import { describe, expect, it } from 'vitest';
import { rulingDeadlineFromDisputedAt, sla, sortCases, URGENT_SECS } from '../src/lib/sla';
import { DAY, HOUR, makeCase, NOW } from './fixtures';

describe('deadline math', () => {
  it('ruling deadline = escrow disputed_at + DISPUTE_RESPONSE_WINDOW_SECS (14 days)', () => {
    expect(DISPUTE_RESPONSE_WINDOW_SECS).toBe(14 * DAY);
    expect(rulingDeadlineFromDisputedAt(NOW)).toBe(NOW + 14 * DAY);
  });

  it('evidence phase while the window is open and a side is missing', () => {
    const c = makeCase({ openedAt: NOW - HOUR, evidenceDeadline: NOW - HOUR + EVIDENCE_WINDOW_SECS });
    const s = sla(c, NOW);
    expect(s.phase).toBe('evidence');
    expect(s.evidenceIn).toBe(EVIDENCE_WINDOW_SECS - HOUR);
    expect(s.rulableFrom).toBe(c.evidenceDeadline);
  });

  it('ready early when both sides submitted', () => {
    const c = makeCase({ evidenceDeadline: NOW + DAY, assistantEvidence: 'b'.repeat(64) });
    const s = sla(c, NOW);
    expect(s.bothSubmitted).toBe(true);
    expect(s.phase).toBe('ready');
    expect(s.rulableFrom).toBe(c.openedAt);
  });

  it('urgent inside the last 24h, elapsed at the deadline (on-chain: now < ruling_deadline)', () => {
    const c = makeCase({ rulingDeadline: NOW + URGENT_SECS - 1 });
    expect(sla(c, NOW).phase).toBe('urgent');
    expect(sla(c, c.rulingDeadline - 1).phase).toBe('urgent');
    expect(sla(c, c.rulingDeadline).phase).toBe('elapsed');
    expect(sla(c, c.rulingDeadline + 5).rulingIn).toBe(-5);
  });
});

describe('queue sorting', () => {
  const a = makeCase({ escrow: 'A'.repeat(32), rulingDeadline: NOW + 3 * DAY, evidenceDeadline: NOW + DAY, amountBase: 5n, openedAt: NOW - 2 });
  const b = makeCase({ escrow: 'B'.repeat(32), rulingDeadline: NOW + 1 * DAY, evidenceDeadline: NOW + 2 * DAY, amountBase: 50n, openedAt: NOW - 3 });
  const c = makeCase({ escrow: 'C'.repeat(32), rulingDeadline: NOW + 2 * DAY, evidenceDeadline: NOW - DAY, amountBase: null, openedAt: NOW - 1 });
  const ids = (xs: { escrow: string }[]) => xs.map((x) => x.escrow[0]).join('');

  it('defaults to earliest ruling deadline first', () => {
    expect(ids(sortCases([a, b, c]))).toBe('BCA');
  });
  it('sorts by evidence deadline, amount (unknown last when desc) and opened', () => {
    expect(ids(sortCases([a, b, c], 'evidenceDeadline'))).toBe('CAB');
    expect(ids(sortCases([a, b, c], 'amount', 'desc'))).toBe('BAC');
    expect(ids(sortCases([a, b, c], 'openedAt', 'desc'))).toBe('CAB');
    expect(ids(sortCases([a, b, c], 'rulingDeadline', 'desc'))).toBe('ACB');
  });
  it('is stable on ties and does not mutate the input', () => {
    const x = makeCase({ escrow: 'X'.repeat(32), rulingDeadline: NOW + DAY });
    const y = makeCase({ escrow: 'Y'.repeat(32), rulingDeadline: NOW + DAY });
    const input = [y, x];
    expect(ids(sortCases(input))).toBe('XY');
    expect(ids(input)).toBe('YX');
  });
});
