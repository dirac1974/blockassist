-- PROPOSED backend migration (not applied; console/ may not edit backend/). Copy into
-- backend/supabase/migrations/<timestamp>_mediator_rulings.sql in a BACKEND PR.
--
-- The mediator console writes one row per ruling decision BEFORE it signs or exports the
-- transaction, so every on-chain ruling has its written reason on record. audit_log stays
-- service-role only; the audit_row trigger records that a row was written (no values).

create type public.ruling_route as enum ('direct', 'squads');

create table public.mediator_rulings (
  id bigint generated always as identity primary key,
  escrow_pda public.solana_address not null,
  mediator_profile_id uuid not null default auth.uid() references public.profiles (id),
  mediator_wallet public.solana_address not null,
  refund_customer boolean not null,
  amount_usdc_base bigint not null check (amount_usdc_base >= 0),
  recipient_wallet public.solana_address not null,
  reason text not null check (char_length(reason) between 20 and 4000),
  route public.ruling_route not null,
  -- per-side evidence verification result shown to the mediator (match / mismatch / none)
  evidence_check jsonb not null default '{}',
  -- direct route: the transaction signature, set once after confirmation
  signature text,
  created_at timestamptz not null default now()
);
create index mediator_rulings_escrow_idx on public.mediator_rulings (escrow_pda, created_at desc);

alter table public.mediator_rulings enable row level security;
grant select, insert on public.mediator_rulings to authenticated;
grant update (signature) on public.mediator_rulings to authenticated;

create policy mediator_rulings_read on public.mediator_rulings for select to authenticated
  using (public.is_staff('mediator'));
create policy mediator_rulings_insert on public.mediator_rulings for insert to authenticated
  with check (public.is_staff('mediator') and mediator_profile_id = auth.uid() and signature is null);
-- signature may be set once, by the mediator who wrote the row
create policy mediator_rulings_sign on public.mediator_rulings for update to authenticated
  using (public.is_staff('mediator') and mediator_profile_id = auth.uid() and signature is null)
  with check (mediator_profile_id = auth.uid());

create trigger mediator_rulings_audit after insert or update on public.mediator_rulings
  for each row execute function public.audit_row('id');
