-- S3: a case indexed before its order kept order_uuid null forever, so neither party saw it or was
-- notified and account deletion did not defer. The indexer runs programs one after the other with a
-- per-run cap, so an escrow backlog is enough to cause it.

create or replace function public.orders_link_dispute() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.disputes set order_uuid = new.id where escrow_pda = new.escrow_pda and order_uuid is null;
  return new;
end $$;
revoke execute on function public.orders_link_dispute() from public, anon, authenticated;
create trigger orders_link_dispute after insert on public.orders for each row execute function public.orders_link_dispute();

-- Same recipients as before; also fires when the order link arrives after the case.
create or replace function public.disputes_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders;
begin
  if new.order_uuid is null then return new; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and old.order_uuid is not null then return new; end if;
  if new.status not in ('opened', 'ruled') then return new; end if;
  select * into o from public.orders where id = new.order_uuid;
  perform public.enqueue(o.customer_profile_id, 'dispute.' || new.status::text, o.id);
  perform public.enqueue(coalesce(o.assistant_profile_id, o.expected_assistant_profile_id), 'dispute.' || new.status::text, o.id);
  return new;
end $$;
drop trigger disputes_notify on public.disputes;
create trigger disputes_notify after insert or update of status, order_uuid on public.disputes
  for each row execute function public.disputes_notify();

update public.disputes d set order_uuid = o.id from public.orders o where o.escrow_pda = d.escrow_pda and d.order_uuid is null;
