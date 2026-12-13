-- Row level security. Clients use the `authenticated` role; mirrors and ledgers are written only by
-- service_role (edge functions), which bypasses RLS. anon gets nothing.

alter table public.profiles enable row level security;
alter table public.staff_roles enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_link_challenges enable row level security;
alter table public.assistant_availability enable row level security;
alter table public.listings enable row level security;
alter table public.orders enable row level security;
alter table public.order_details enable row level security;
alter table public.order_messages enable row level security;
alter table public.evidence_objects enable row level security;
alter table public.disputes enable row level security;
alter table public.push_tokens enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.chain_events enable row level security;
alter table public.indexer_cursors enable row level security;
alter table public.audit_log enable row level security;
alter table public.rate_limits enable row level security;
alter table public.deletion_requests enable row level security;

-- Table privileges first (defence in depth under RLS).
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- profiles: everyone signed in sees the public card columns; only the owner writes.
grant select (id, display_name, is_assistant, created_at, deleted_at) on public.profiles to authenticated;
grant insert (id, display_name, is_assistant) on public.profiles to authenticated;
grant update (display_name, is_assistant) on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated using (deleted_at is null or id = auth.uid());
create policy profiles_insert_self on public.profiles for insert to authenticated with check (id = auth.uid());
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

grant select on public.staff_roles to authenticated;
create policy staff_roles_read_own on public.staff_roles for select to authenticated using (profile_id = auth.uid());

-- wallets: own only (the wallet <-> person link is personal data); writes via link-wallet.
grant select on public.wallets to authenticated;
create policy wallets_read_own on public.wallets for select to authenticated using (profile_id = auth.uid());

-- availability: the assistant writes their own row; signed-in users see live, opted-in cells only.
grant select, insert, update, delete on public.assistant_availability to authenticated;
create policy availability_read_live on public.assistant_availability for select to authenticated
  using (profile_id = auth.uid() or (available and expires_at > now()));
create policy availability_write_own on public.assistant_availability for insert to authenticated
  with check (profile_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_assistant));
create policy availability_update_own on public.assistant_availability for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy availability_delete_own on public.assistant_availability for delete to authenticated using (profile_id = auth.uid());

-- listings: public on-chain data, readable by every signed-in user.
grant select on public.listings to authenticated;
create policy listings_read on public.listings for select to authenticated using (true);

-- orders: parties only (customer, expected / accepted assistant); mediators see all.
grant select on public.orders to authenticated;
create policy orders_read_party on public.orders for select to authenticated using (
  auth.uid() in (customer_profile_id, expected_assistant_profile_id, assistant_profile_id)
  or public.is_staff('mediator')
);

grant select, insert on public.order_details to authenticated;
create policy order_details_insert_own on public.order_details for insert to authenticated
  with check (customer_profile_id = auth.uid());
create policy order_details_read on public.order_details for select to authenticated using (
  customer_profile_id = auth.uid()
  or exists (
    select 1 from public.orders o
    where o.order_id = order_details.order_id
      and o.customer_profile_id = order_details.customer_profile_id
      and auth.uid() in (o.expected_assistant_profile_id, o.assistant_profile_id)
  )
  or public.is_staff('mediator')
);

grant select, insert on public.order_messages to authenticated;
grant usage on all sequences in schema public to authenticated;
create policy messages_read_party on public.order_messages for select to authenticated
  using (public.is_order_party(order_uuid) or public.is_staff('mediator'));
create policy messages_insert_party on public.order_messages for insert to authenticated with check (
  sender_profile_id = auth.uid()
  and public.is_order_party(order_uuid)
  and exists (select 1 from public.orders o where o.id = order_uuid and o.state not in ('initialized', 'cancelled'))
);

grant select, insert on public.evidence_objects to authenticated;
create policy evidence_read_party on public.evidence_objects for select to authenticated
  using (public.is_order_party(order_uuid) or public.is_staff('mediator'));
create policy evidence_insert_party on public.evidence_objects for insert to authenticated with check (
  uploader_profile_id = auth.uid()
  and public.is_order_party(order_uuid)
  and exists (select 1 from public.orders o where o.id = order_uuid and o.state in ('in_progress', 'awaiting_acceptance', 'disputed'))
);

grant select on public.disputes to authenticated;
create policy disputes_read_party on public.disputes for select to authenticated
  using (public.is_order_party(order_uuid) or public.is_staff('mediator'));

grant select, insert, update, delete on public.push_tokens to authenticated;
create policy push_tokens_own on public.push_tokens for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

grant select, insert on public.deletion_requests to authenticated;
create policy deletion_requests_own_read on public.deletion_requests for select to authenticated using (profile_id = auth.uid());
create policy deletion_requests_own_insert on public.deletion_requests for insert to authenticated
  with check (profile_id = auth.uid() and status = 'pending');

-- No client policies (service_role only): wallet_link_challenges, notification_outbox,
-- chain_events, indexer_cursors, audit_log, rate_limits.

-- Functions clients may call (RLS helpers are evaluated inside policies as the caller).
grant execute on function public.is_staff(public.staff_role) to authenticated;
grant execute on function public.is_order_party(uuid) to authenticated;
grant execute on function public.is_order_party_path(text) to authenticated;

-- Indexer / ops entry points: service_role only.
grant execute on all functions in schema public to service_role;
revoke execute on function public.ingest_chain_event(jsonb) from public, anon, authenticated;
revoke execute on function public.set_state_hint(jsonb) from public, anon, authenticated;
