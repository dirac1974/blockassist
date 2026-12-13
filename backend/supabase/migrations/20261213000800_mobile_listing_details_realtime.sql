-- MOBILE-008: off-chain listing descriptions + realtime order status for the app.

-- Listing description (the chain holds only title, price and terms_hash = sha256 of the canonical
-- details JSON). Written by the lister before create_listing lands; the app shows a row only when
-- sha256(details) matches the on-chain terms_hash, so a squatted or edited row is never displayed.
create table public.listing_details (
  listing_pda public.solana_address primary key,
  lister_profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  terms_hash public.hex32 not null,
  details jsonb not null check (pg_column_size(details) <= 4096),
  created_at timestamptz not null default now()
);
create index listing_details_lister_idx on public.listing_details (lister_profile_id);

alter table public.listing_details enable row level security;
revoke all on public.listing_details from anon, authenticated;
grant select, insert on public.listing_details to authenticated;
create policy listing_details_read on public.listing_details for select to authenticated using (true);
-- Own rows only, and never for a listing the mirror already attributes to someone else.
create policy listing_details_insert_own on public.listing_details for insert to authenticated with check (
  lister_profile_id = auth.uid()
  and not exists (
    select 1 from public.listings l
    where l.listing_pda = listing_details.listing_pda and l.lister_profile_id is distinct from auth.uid()
  )
);

-- Live order status in the app: postgres_changes on the mirrors (Realtime applies the select RLS
-- policies above). The publication exists on Supabase stacks only.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.orders, public.disputes;
  end if;
end $$;
