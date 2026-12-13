-- BACKEND-001: off-chain schema. No PII on-chain; this database holds the PII (display names,
-- order details, chat, evidence metadata, coarse location) and a read mirror of on-chain state.

-- Matches contracts/programs/escrow EscrowState exactly (same order as the Rust enum).
create type public.escrow_state as enum (
  'initialized', 'funded', 'in_progress', 'awaiting_acceptance',
  'completed', 'disputed', 'refunded', 'cancelled'
);
-- Matches contracts/programs/marketplace ListingState.
create type public.listing_state as enum ('open', 'accepted', 'cancelled', 'expired');
create type public.finalize_mode as enum ('manual', 'optimistic');
create type public.dispute_status as enum ('opened', 'ruled', 'expired');
create type public.staff_role as enum ('mediator', 'support');
create type public.evidence_kind as enum ('deliverable', 'dispute');
create type public.push_platform as enum ('ios', 'android');
create type public.outbox_status as enum ('pending', 'sent', 'failed');
create type public.deletion_status as enum ('pending', 'done', 'rejected');

create domain public.hex32 as text check (value ~ '^[0-9a-f]{64}$');
create domain public.solana_address as text check (value ~ '^[1-9A-HJ-NP-Za-km-z]{32,44}$');

-- id = auth.uid() (JWT sub minted from the Privy session; see docs/architecture/backend.md §4).
create table public.profiles (
  id uuid primary key,
  privy_did text unique,
  display_name text check (char_length(display_name) between 1 and 60),
  is_assistant boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table public.staff_roles (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  role public.staff_role not null,
  granted_at timestamptz not null default now(),
  granted_by text not null,
  primary key (profile_id, role)
);

-- Written only by the link-wallet edge function after an ed25519 proof.
create table public.wallets (
  address public.solana_address primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  verified_at timestamptz not null default now()
);
create index wallets_profile_idx on public.wallets (profile_id);

create table public.wallet_link_challenges (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  address public.solana_address not null,
  nonce text not null unique,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index wallet_link_challenges_lookup_idx on public.wallet_link_challenges (profile_id, address, issued_at desc);

-- Coarse (geohash precision 5, about 4.9 km x 4.9 km) and short-lived. Assistant opt-in only.
create table public.assistant_availability (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  available boolean not null default true,
  geohash5 text not null check (geohash5 ~ '^[0-9b-hjkmnp-z]{5}$'),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  check (expires_at <= updated_at + interval '1 hour')
);
create index assistant_availability_cell_idx on public.assistant_availability (geohash5, expires_at) where available;

-- Mirror of marketplace Listing accounts (indexer-written).
create table public.listings (
  listing_pda public.solana_address primary key,
  listing_id public.hex32 not null,
  lister_wallet public.solana_address not null,
  lister_profile_id uuid references public.profiles (id) on delete set null,
  title text,
  price_usdc_base bigint check (price_usdc_base >= 0),
  terms_hash public.hex32,
  usdc_mint public.solana_address,
  state public.listing_state not null,
  created_at_chain timestamptz,
  expires_at timestamptz,
  accepted_at timestamptz,
  taker public.solana_address,
  last_slot bigint not null,
  last_signature text not null,
  updated_at timestamptz not null default now(),
  unique (listing_id, lister_wallet)
);
create index listings_open_idx on public.listings (state, expires_at) where state = 'open';
create index listings_lister_idx on public.listings (lister_profile_id);

-- Mirror of escrow accounts. state = finalized commitment only; state_hint = confirmed, UI only.
create table public.orders (
  id uuid primary key default gen_random_uuid(),
  escrow_pda public.solana_address not null unique,
  order_id public.hex32 not null,
  customer_wallet public.solana_address not null,
  customer_profile_id uuid references public.profiles (id) on delete set null,
  expected_assistant_wallet public.solana_address,
  expected_assistant_profile_id uuid references public.profiles (id) on delete set null,
  assistant_wallet public.solana_address,
  assistant_profile_id uuid references public.profiles (id) on delete set null,
  listing_id public.hex32,
  amount_usdc_base bigint check (amount_usdc_base >= 0),
  usdc_mint public.solana_address,
  order_hash public.hex32,
  terms_hash public.hex32,
  deliverable_hash public.hex32,
  state public.escrow_state not null,
  state_hint public.escrow_state,
  state_hint_slot bigint,
  state_hint_at timestamptz,
  created_at_chain timestamptz,
  funded_at timestamptz,
  accepted_at timestamptz,
  delivered_at timestamptz,
  finalize_eligible_at timestamptz,
  disputed_at timestamptz,
  resolve_deadline timestamptz,
  resolved_at timestamptz,
  finalize_mode public.finalize_mode,
  refund_customer boolean,
  payout_amount_usdc_base bigint,
  closed_at timestamptz,
  last_slot bigint not null,
  last_signature text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index orders_order_id_idx on public.orders (order_id);
create index orders_customer_idx on public.orders (customer_profile_id, updated_at desc);
create index orders_assistant_idx on public.orders (assistant_profile_id, updated_at desc);
create index orders_expected_assistant_idx on public.orders (expected_assistant_profile_id, updated_at desc);
create index orders_customer_wallet_idx on public.orders (customer_wallet);
create index orders_assistant_wallet_idx on public.orders (assistant_wallet);
create index orders_expected_wallet_idx on public.orders (expected_assistant_wallet);

-- Off-chain order content (drop-off notes, items). sha256 of the canonical JSON = on-chain order_hash.
create table public.order_details (
  order_id public.hex32 primary key,
  customer_profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  order_hash public.hex32 not null,
  details jsonb not null check (pg_column_size(details) <= 8192),
  created_at timestamptz not null default now()
);

create table public.order_messages (
  id bigint generated always as identity primary key,
  order_uuid uuid not null references public.orders (id) on delete cascade,
  sender_profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index order_messages_order_idx on public.order_messages (order_uuid, created_at);

-- Files live in the private Storage bucket "evidence" at <order uuid>/<uploader uuid>/<sha256>.
create table public.evidence_objects (
  id uuid primary key default gen_random_uuid(),
  order_uuid uuid not null references public.orders (id) on delete cascade,
  uploader_profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  kind public.evidence_kind not null,
  storage_path text not null unique,
  sha256 public.hex32 not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 20971520),
  mime_type text not null check (mime_type in ('image/jpeg', 'image/png', 'image/heic', 'application/pdf')),
  created_at timestamptz not null default now(),
  check (storage_path = order_uuid::text || '/' || uploader_profile_id::text || '/' || sha256)
);
create index evidence_objects_order_idx on public.evidence_objects (order_uuid);

-- Mirror of dispute Case accounts (keyed by escrow, like the on-chain case PDA).
create table public.disputes (
  escrow_pda public.solana_address primary key,
  order_uuid uuid references public.orders (id) on delete set null,
  opener_wallet public.solana_address,
  bond_amount_usdc_base bigint,
  customer_evidence_hash public.hex32,
  assistant_evidence_hash public.hex32,
  opened_at timestamptz,
  evidence_deadline timestamptz,
  ruling_deadline timestamptz,
  collateral_locked boolean,
  status public.dispute_status not null default 'opened',
  refund_customer boolean,
  winner_wallet public.solana_address,
  mediator_wallet public.solana_address,
  bond_refunded_usdc_base bigint,
  last_slot bigint not null,
  last_signature text not null,
  updated_at timestamptz not null default now()
);
create index disputes_order_idx on public.disputes (order_uuid);

create table public.push_tokens (
  token text primary key check (token ~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$'),
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  platform public.push_platform not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index push_tokens_profile_idx on public.push_tokens (profile_id);

create table public.notification_outbox (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  order_uuid uuid references public.orders (id) on delete cascade,
  status public.outbox_status not null default 'pending',
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notification_outbox_pending_idx on public.notification_outbox (created_at) where status = 'pending';

-- Raw decoded events, the idempotency ledger: one row per (signature, event index in log stream).
create table public.chain_events (
  signature text not null,
  event_index int not null,
  slot bigint not null,
  block_time timestamptz,
  program text not null check (program in ('escrow', 'marketplace', 'dispute')),
  name text not null,
  data jsonb not null,
  account_keys text[] not null default '{}',
  escrow_pda text,
  listing_pda text,
  applied boolean not null default false,
  applied_at timestamptz,
  ingested_at timestamptz not null default now(),
  primary key (signature, event_index)
);
create index chain_events_pending_escrow_idx on public.chain_events (escrow_pda, slot, event_index) where not applied;
create index chain_events_pending_listing_idx on public.chain_events (listing_pda, slot, event_index) where not applied;
create index chain_events_orphans_idx on public.chain_events ((data ->> 'order_id')) where escrow_pda is null and program = 'escrow';

create table public.indexer_cursors (
  program_id text primary key,
  last_signature text not null,
  last_slot bigint not null,
  updated_at timestamptz not null default now()
);

-- Append-only. Column names only, never values, so the log itself holds no PII.
create table public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid,
  db_role text not null default current_user,
  action text not null,
  table_name text not null,
  row_key text,
  detail jsonb not null default '{}'
);
create index audit_log_row_idx on public.audit_log (table_name, row_key, at desc);

create table public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (key, window_start)
);

create table public.deletion_requests (
  id bigint generated always as identity primary key,
  profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  requested_at timestamptz not null default now(),
  status public.deletion_status not null default 'pending',
  completed_at timestamptz,
  note text
);
create unique index deletion_requests_one_pending_idx on public.deletion_requests (profile_id) where status = 'pending';
