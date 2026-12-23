-- S8: a mediator could read every order, chat, order note and evidence file. Now only those of an
-- order with an open dispute case. There is no per-mediator assignment yet: every mediator sees every
-- open case.

create or replace function public.is_case_mediator(p_order uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_staff('mediator') and exists (
    select 1 from public.orders o join public.disputes d on d.escrow_pda = o.escrow_pda
    where o.id = p_order and d.status = 'opened'
  );
$$;

create or replace function public.is_case_mediator_path(p_folder text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then public.is_case_mediator(p_folder::uuid)
    else false
  end;
$$;
revoke execute on function public.is_case_mediator(uuid), public.is_case_mediator_path(text) from public, anon;
grant execute on function public.is_case_mediator(uuid), public.is_case_mediator_path(text) to authenticated;

drop policy orders_read_party on public.orders;
create policy orders_read_party on public.orders for select to authenticated using (
  auth.uid() in (customer_profile_id, expected_assistant_profile_id, assistant_profile_id)
  or public.is_case_mediator(id)
);

drop policy messages_read_party on public.order_messages;
create policy messages_read_party on public.order_messages for select to authenticated
  using (public.is_order_party(order_uuid) or public.is_case_mediator(order_uuid));

drop policy evidence_read_party on public.evidence_objects;
create policy evidence_read_party on public.evidence_objects for select to authenticated
  using (public.is_order_party(order_uuid) or public.is_case_mediator(order_uuid));

drop policy evidence_objects_read on storage.objects;
create policy evidence_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'evidence'
  and (public.is_order_party_path((storage.foldername(name))[1]) or public.is_case_mediator_path((storage.foldername(name))[1]))
);
-- order_details: see the next migration.
