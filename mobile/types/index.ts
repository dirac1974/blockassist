// Order status = the escrow program's EscrowState, one value per on-chain variant, spelled like the
// Supabase `escrow_state` enum. Listings have their own lifecycle (`listing_state`).
export const ORDER_STATUSES = [
  'initialized',
  'funded',
  'in_progress',
  'awaiting_acceptance',
  'completed',
  'disputed',
  'refunded',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const LISTING_STATUSES = ['open', 'accepted', 'cancelled', 'expired'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export type OrderRole = 'customer' | 'assistant' | 'observer';

// Amounts are USDC base units (6 decimals) as bigint; timestamps are unix ms (0 = not set).
export type Order = {
  escrow: string;
  orderUuid: string | null;
  orderIdHex: string;
  listingIdHex: string;
  customer: string;
  assistant: string | null;
  expectedAssistant: string;
  amountUsdcBase: bigint;
  status: OrderStatus;
  deliverableHashHex: string | null;
  orderHashHex: string | null;
  createdAt: number;
  deliveredAt: number;
  disputedAt: number;
  updatedAt: number;
  source: 'supabase' | 'chain';
};

export type Listing = {
  pda: string;
  listingIdHex: string;
  lister: string;
  title: string;
  priceUsdcBase: bigint;
  termsHashHex: string;
  status: ListingStatus;
  createdAt: number;
  expiresAt: number;
  source: 'supabase' | 'chain';
};

export type Assistant = {
  wallet: string;
  displayName: string;
  tier: 'Bronze' | 'Silver' | 'Gold' | 'Platinum';
  completedOrders: number;
  disputeLossRate: number;
};
