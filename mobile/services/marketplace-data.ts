import { fetchCase, fetchEscrow, fetchListing, casePda, type ProgramIds } from '@blockassist/sdk';
import { PublicKey, type Connection } from '@solana/web3.js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { canonicalJson, sha256Hex } from '../lib/hash';
import type { Listing, ListingStatus, Order } from '../types';
import { listingFromAccount, orderFromAccount, scanOpenListings, scanOrdersFor } from './chain-reads';
import { effectiveOrderStatus } from './escrow-status';

// Reads: the Supabase mirror first (RLS-scoped, cheap), the chain when Supabase is not configured,
// errors, or does not have the row yet (indexer lag). Amounts are selected as text so a bigint never
// passes through a JS number.
export type DataDeps = {
  db: SupabaseClient;
  useDb: boolean;
  connection: Connection;
  ids: ProgramIds;
  now?: () => number;
};

const LISTING_COLUMNS =
  'listing_pda, listing_id, lister_wallet, title, price_usdc_base::text, terms_hash, state, created_at_chain, expires_at';
const ORDER_COLUMNS =
  'id, escrow_pda, order_id, listing_id, customer_wallet, assistant_wallet, expected_assistant_wallet, amount_usdc_base::text, ' +
  'state, state_hint, state_hint_at, deliverable_hash, order_hash, created_at_chain, delivered_at, disputed_at, updated_at';

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const ms = (v: unknown): number => (typeof v === 'string' ? Date.parse(v) || 0 : 0);
const big = (v: unknown): bigint => {
  if (typeof v !== 'string' || !/^\d+$/.test(v)) throw new Error(`expected an integer string, got ${String(v)}`);
  return BigInt(v);
};

export function listingFromRow(r: Row): Listing {
  return {
    pda: str(r.listing_pda),
    listingIdHex: str(r.listing_id),
    lister: str(r.lister_wallet),
    title: str(r.title),
    priceUsdcBase: big(r.price_usdc_base),
    termsHashHex: str(r.terms_hash),
    status: str(r.state) as ListingStatus,
    createdAt: ms(r.created_at_chain),
    expiresAt: ms(r.expires_at),
    source: 'supabase',
  };
}

export function orderFromRow(r: Row, now: number = Date.now()): Order {
  const status = effectiveOrderStatus(
    { state: r.state, state_hint: r.state_hint, state_hint_at: typeof r.state_hint_at === 'string' ? r.state_hint_at : null },
    now,
  );
  if (!status) throw new Error(`unknown escrow state ${String(r.state)}`);
  return {
    escrow: str(r.escrow_pda),
    orderUuid: str(r.id) || null,
    orderIdHex: str(r.order_id),
    listingIdHex: str(r.listing_id),
    customer: str(r.customer_wallet),
    assistant: str(r.assistant_wallet) || null,
    expectedAssistant: str(r.expected_assistant_wallet),
    amountUsdcBase: big(r.amount_usdc_base),
    status,
    deliverableHashHex: str(r.deliverable_hash) || null,
    orderHashHex: str(r.order_hash) || null,
    createdAt: ms(r.created_at_chain),
    deliveredAt: ms(r.delivered_at),
    disputedAt: ms(r.disputed_at),
    updatedAt: ms(r.updated_at),
    source: 'supabase',
  };
}

const now = (d: DataDeps): number => (d.now ?? Date.now)();

export async function fetchOpenListings(d: DataDeps): Promise<Listing[]> {
  if (d.useDb) {
    const { data, error } = await d.db
      .from('listings')
      .select(LISTING_COLUMNS)
      .eq('state', 'open')
      .gt('expires_at', new Date(now(d)).toISOString())
      .order('created_at_chain', { ascending: false })
      .limit(50);
    if (!error && data) return (data as unknown as Row[]).map(listingFromRow);
  }
  return scanOpenListings(d.connection, d.ids, now(d));
}

export async function fetchListingByPda(d: DataDeps, pda: string): Promise<Listing | null> {
  if (d.useDb) {
    const { data, error } = await d.db.from('listings').select(LISTING_COLUMNS).eq('listing_pda', pda).maybeSingle();
    if (!error && data) return listingFromRow(data as unknown as Row);
  }
  const acc = await fetchListing(d.connection, d.ids, new PublicKey(pda));
  return acc ? listingFromAccount(pda, acc) : null;
}

export async function fetchMyOrders(d: DataDeps, wallet: string): Promise<Order[]> {
  if (d.useDb) {
    const { data, error } = await d.db
      .from('orders')
      .select(ORDER_COLUMNS)
      .or(`customer_wallet.eq.${wallet},expected_assistant_wallet.eq.${wallet},assistant_wallet.eq.${wallet}`)
      .order('updated_at', { ascending: false })
      .limit(100);
    if (!error && data) return (data as unknown as Row[]).map((r) => orderFromRow(r, now(d)));
  }
  return scanOrdersFor(d.connection, d.ids, wallet);
}

// The mirror row when there is one; the escrow account otherwise. `preferChain` is for the moments
// right after this device sent a transaction, before the indexer has caught up.
export async function fetchOrder(d: DataDeps, escrow: string, opts: { preferChain?: boolean } = {}): Promise<Order | null> {
  let mirrored: Order | null = null;
  if (d.useDb) {
    const { data, error } = await d.db.from('orders').select(ORDER_COLUMNS).eq('escrow_pda', escrow).maybeSingle();
    if (!error && data) mirrored = orderFromRow(data as unknown as Row, now(d));
  }
  if (mirrored && !opts.preferChain) return mirrored;
  const acc = await fetchEscrow(d.connection, d.ids, new PublicKey(escrow));
  if (!acc) return mirrored;
  const onChain = orderFromAccount(escrow, acc);
  return mirrored ? { ...onChain, orderUuid: mirrored.orderUuid, source: 'chain' } : onChain;
}

export async function hasOpenCase(d: DataDeps, escrow: string): Promise<boolean> {
  if (d.useDb) {
    const { data, error } = await d.db.from('disputes').select('status').eq('escrow_pda', escrow).maybeSingle();
    if (!error && data) return (data as { status?: string }).status === 'opened';
  }
  const c = await fetchCase(d.connection, d.ids, casePda(d.ids, new PublicKey(escrow)));
  return c !== null;
}

export async function fetchOrderNotes(d: DataDeps, orderIdHex: string): Promise<string | null> {
  if (!d.useDb) return null;
  const { data, error } = await d.db.from('order_details').select('details').eq('order_id', orderIdHex).maybeSingle();
  if (error || !data) return null;
  const notes = (data as { details?: { notes?: unknown } }).details?.notes;
  return typeof notes === 'string' ? notes : null;
}

// Live status: any change to this order's mirror row (RLS still applies to realtime) triggers onChange;
// the caller refetches so amounts keep going through the text cast.
export function subscribeOrder(d: Pick<DataDeps, 'db' | 'useDb'>, escrow: string, onChange: () => void): () => void {
  if (!d.useDb) return () => undefined;
  const channel = d.db
    .channel(`order:${escrow}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `escrow_pda=eq.${escrow}` }, () => onChange())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'disputes', filter: `escrow_pda=eq.${escrow}` }, () => onChange())
    .subscribe();
  return () => {
    void d.db.removeChannel(channel);
  };
}

export async function saveOrderDetails(
  d: Pick<DataDeps, 'db' | 'useDb'>,
  row: { order_id: string; order_hash: string; details: unknown },
): Promise<void> {
  if (!d.useDb) return;
  const { error } = await d.db.from('order_details').insert(row);
  if (error) throw new Error(`could not save order details: ${error.message}`);
}

export async function saveListingDetails(
  d: Pick<DataDeps, 'db' | 'useDb'>,
  row: { listing_pda: string; terms_hash: string; details: unknown },
): Promise<void> {
  if (!d.useDb) return;
  const { error } = await d.db.from('listing_details').insert(row);
  if (error) throw new Error(`could not save listing details: ${error.message}`);
}

export type ListingDescription = { description: string; city: string };

// Shown only when the stored JSON hashes to the listing's on-chain terms_hash.
export async function fetchListingDescription(d: DataDeps, listing: Pick<Listing, 'pda' | 'termsHashHex'>): Promise<ListingDescription | null> {
  if (!d.useDb) return null;
  const { data, error } = await d.db.from('listing_details').select('details').eq('listing_pda', listing.pda).maybeSingle();
  if (error || !data) return null;
  const details = (data as { details?: Record<string, unknown> }).details;
  if (!details || sha256Hex(canonicalJson(details)) !== listing.termsHashHex.toLowerCase()) return null;
  return { description: String(details.description ?? ''), city: String(details.city ?? '') };
}
