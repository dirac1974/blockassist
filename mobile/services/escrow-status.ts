import { EscrowStatus, ListingStatus as SdkListingStatus } from '@blockassist/sdk';
import type { ListingStatus, Order, OrderRole, OrderStatus } from '../types';

const ESCROW_TO_ORDER: Record<EscrowStatus, OrderStatus> = {
  [EscrowStatus.Initialized]: 'initialized',
  [EscrowStatus.Funded]: 'funded',
  [EscrowStatus.InProgress]: 'in_progress',
  [EscrowStatus.AwaitingAcceptance]: 'awaiting_acceptance',
  [EscrowStatus.Completed]: 'completed',
  [EscrowStatus.Disputed]: 'disputed',
  [EscrowStatus.Refunded]: 'refunded',
  [EscrowStatus.Cancelled]: 'cancelled',
};

const ORDER_TO_ESCROW = Object.fromEntries(
  Object.entries(ESCROW_TO_ORDER).map(([k, v]) => [v, k as EscrowStatus]),
) as Record<OrderStatus, EscrowStatus>;

const LISTING_FROM_SDK: Record<SdkListingStatus, ListingStatus> = {
  [SdkListingStatus.Open]: 'open',
  [SdkListingStatus.Accepted]: 'accepted',
  [SdkListingStatus.Cancelled]: 'cancelled',
  [SdkListingStatus.Expired]: 'expired',
};

export const orderStatusFromEscrow = (s: EscrowStatus): OrderStatus => ESCROW_TO_ORDER[s];
export const escrowStatusFromOrder = (s: OrderStatus): EscrowStatus => ORDER_TO_ESCROW[s];
export const listingStatusFromSdk = (s: SdkListingStatus): ListingStatus => LISTING_FROM_SDK[s];

export function parseOrderStatus(value: unknown): OrderStatus | null {
  return typeof value === 'string' && value in ORDER_TO_ESCROW ? (value as OrderStatus) : null;
}

// The mirror's `state` is finalized; `state_hint` is the confirmed state, shown for 2 minutes at most
// (backend.md section 6.6). A hint older than that is stale and ignored.
export const STATE_HINT_TTL_MS = 2 * 60_000;
export function effectiveOrderStatus(
  row: { state: unknown; state_hint?: unknown; state_hint_at?: string | null },
  now: number = Date.now(),
): OrderStatus | null {
  const state = parseOrderStatus(row.state);
  const hint = parseOrderStatus(row.state_hint);
  if (hint && row.state_hint_at) {
    const at = Date.parse(row.state_hint_at);
    if (Number.isFinite(at) && now - at <= STATE_HINT_TTL_MS) return hint;
  }
  return state;
}

export const TERMINAL_STATUSES: readonly OrderStatus[] = ['completed', 'refunded', 'cancelled'];
export const isActive = (s: OrderStatus): boolean => !TERMINAL_STATUSES.includes(s);

export function roleFor(order: Pick<Order, 'customer' | 'assistant' | 'expectedAssistant'>, wallet: string | null): OrderRole {
  if (!wallet) return 'observer';
  if (order.customer === wallet) return 'customer';
  if (order.assistant === wallet || order.expectedAssistant === wallet) return 'assistant';
  return 'observer';
}

export type OrderAction =
  | 'cancel'
  | 'acceptListing'
  | 'markDelivered'
  | 'acceptDelivery'
  | 'disputeDelivery'
  | 'openCase'
  | 'submitEvidence';

// What each party can do in each escrow state (escrow-state-machine.md section 4). Time-gated
// cranks (reclaim_expired, finalize_optimistic, expire_dispute) are not offered yet.
export function actionsFor(status: OrderStatus, role: OrderRole, opts: { caseOpen?: boolean } = {}): OrderAction[] {
  if (role === 'observer') return [];
  switch (status) {
    case 'initialized':
    case 'funded':
      return role === 'customer' ? ['cancel'] : status === 'funded' ? ['acceptListing'] : [];
    case 'in_progress':
      return role === 'assistant' ? ['markDelivered', 'disputeDelivery'] : ['disputeDelivery'];
    case 'awaiting_acceptance':
      return role === 'customer' ? ['acceptDelivery', 'disputeDelivery'] : ['disputeDelivery'];
    case 'disputed':
      return opts.caseOpen ? ['submitEvidence'] : ['openCase'];
    default:
      return [];
  }
}
