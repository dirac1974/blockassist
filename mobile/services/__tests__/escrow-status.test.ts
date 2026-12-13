import { ESCROW_STATUS_ORDER, EscrowStatus, LISTING_STATUS_ORDER, ListingStatus } from '@blockassist/sdk';
import { describe, expect, it } from 'vitest';
import { LISTING_STATUSES, ORDER_STATUSES } from '../../types';
import {
  actionsFor,
  effectiveOrderStatus,
  escrowStatusFromOrder,
  isActive,
  listingStatusFromSdk,
  orderStatusFromEscrow,
  parseOrderStatus,
  roleFor,
} from '../escrow-status';

describe('order status = the 8 escrow states', () => {
  it('maps every EscrowStatus in on-chain order to the Supabase escrow_state spelling', () => {
    expect(ESCROW_STATUS_ORDER.map(orderStatusFromEscrow)).toEqual([
      'initialized',
      'funded',
      'in_progress',
      'awaiting_acceptance',
      'completed',
      'disputed',
      'refunded',
      'cancelled',
    ]);
    expect([...ORDER_STATUSES]).toEqual(ESCROW_STATUS_ORDER.map(orderStatusFromEscrow));
  });
  it('round-trips and has no listing-only states', () => {
    for (const s of ESCROW_STATUS_ORDER) expect(escrowStatusFromOrder(orderStatusFromEscrow(s))).toBe(s);
    expect(parseOrderStatus('open')).toBeNull();
    expect(parseOrderStatus('expired')).toBeNull();
    expect(parseOrderStatus('refunded')).toBe('refunded');
  });
  it('maps listing states separately', () => {
    expect(LISTING_STATUS_ORDER.map(listingStatusFromSdk)).toEqual([...LISTING_STATUSES]);
    expect(listingStatusFromSdk(ListingStatus.Accepted)).toBe('accepted');
  });
  it('terminal states are completed, refunded and cancelled', () => {
    expect(ORDER_STATUSES.filter((s) => !isActive(s))).toEqual(['completed', 'refunded', 'cancelled']);
  });
});

describe('effectiveOrderStatus (finalized state + confirmed hint)', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  it('uses a fresh hint, ignores a stale one', () => {
    const fresh = { state: 'funded', state_hint: 'in_progress', state_hint_at: '2026-12-13T11:59:00Z' };
    const stale = { ...fresh, state_hint_at: '2026-12-13T11:57:59Z' };
    expect(effectiveOrderStatus(fresh, now)).toBe('in_progress');
    expect(effectiveOrderStatus(stale, now)).toBe('funded');
    expect(effectiveOrderStatus({ state: 'disputed' }, now)).toBe('disputed');
    expect(effectiveOrderStatus({ state: 'bogus' }, now)).toBeNull();
  });
});

describe('actionsFor / roleFor', () => {
  const order = { customer: 'C', assistant: null, expectedAssistant: 'A' };
  it('derives the role from the wallet', () => {
    expect(roleFor(order, 'C')).toBe('customer');
    expect(roleFor(order, 'A')).toBe('assistant');
    expect(roleFor({ ...order, assistant: 'A2' }, 'A2')).toBe('assistant');
    expect(roleFor(order, 'X')).toBe('observer');
    expect(roleFor(order, null)).toBe('observer');
  });
  it('follows the escrow state machine', () => {
    expect(actionsFor('funded', 'customer')).toEqual(['cancel']);
    expect(actionsFor('funded', 'assistant')).toEqual(['acceptListing']);
    expect(actionsFor('initialized', 'assistant')).toEqual([]);
    expect(actionsFor('in_progress', 'assistant')).toEqual(['markDelivered', 'disputeDelivery']);
    expect(actionsFor('in_progress', 'customer')).toEqual(['disputeDelivery']);
    expect(actionsFor('awaiting_acceptance', 'customer')).toEqual(['acceptDelivery', 'disputeDelivery']);
    expect(actionsFor('awaiting_acceptance', 'assistant')).toEqual(['disputeDelivery']);
    expect(actionsFor('disputed', 'customer')).toEqual(['openCase']);
    expect(actionsFor('disputed', 'assistant', { caseOpen: true })).toEqual(['submitEvidence']);
    for (const s of ['completed', 'refunded', 'cancelled'] as const) expect(actionsFor(s, 'customer')).toEqual([]);
    expect(actionsFor('funded', 'observer')).toEqual([]);
    expect(EscrowStatus.Funded).toBe('Funded');
  });
});
