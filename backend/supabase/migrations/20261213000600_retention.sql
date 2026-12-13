-- Retention and deletion (Nevada SB 370 / CCPA-style requests). Proposed periods; owner + counsel to confirm.
--   availability: deleted at expiry (minutes);   link challenges: 1 day;   rate-limit rows: 1 day
--   order_details + messages: 180 days after the order settles, unless a dispute is open
--   outbox: 30 days after send;   chain mirrors + audit_log: kept (financial record, public chain data)

create or replace function public.purge_expired() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v jsonb := '{}';
  n int;
begin
  delete from public.assistant_availability where expires_at < now();
  get diagnostics n = row_count; v := v || jsonb_build_object('availability', n);
  delete from public.wallet_link_challenges where expires_at < now() - interval '1 day';
  get diagnostics n = row_count; v := v || jsonb_build_object('challenges', n);
  delete from public.rate_limits where window_start < now() - interval '1 day';
  get diagnostics n = row_count; v := v || jsonb_build_object('rate_limits', n);
  delete from public.notification_outbox where status <> 'pending' and created_at < now() - interval '30 days';
  get diagnostics n = row_count; v := v || jsonb_build_object('outbox', n);
  delete from public.order_messages m using public.orders o
  where m.order_uuid = o.id and o.resolved_at < now() - interval '180 days'
    and not exists (select 1 from public.disputes d where d.order_uuid = o.id and d.status = 'opened');
  get diagnostics n = row_count; v := v || jsonb_build_object('messages', n);
  delete from public.order_details od using public.orders o
  where od.order_id = o.order_id and od.customer_profile_id = o.customer_profile_id
    and o.resolved_at < now() - interval '180 days'
    and not exists (select 1 from public.disputes d where d.order_uuid = o.id and d.status = 'opened');
  get diagnostics n = row_count; v := v || jsonb_build_object('order_details', n);
  return v;
end $$;

-- Anonymises a profile. Returns the evidence storage paths the caller (an edge function with the
-- service key) must delete through the Storage API; rows in storage.objects are not files.
create or replace function public.process_deletion_request(p_request bigint) returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.deletion_requests;
  v_paths text[];
begin
  select * into r from public.deletion_requests where id = p_request and status = 'pending' for update;
  if not found then raise exception 'no pending deletion request %', p_request; end if;
  if exists (
    select 1 from public.disputes d join public.orders o on o.id = d.order_uuid
    where d.status = 'opened' and r.profile_id in (o.customer_profile_id, o.assistant_profile_id, o.expected_assistant_profile_id)
  ) then
    update public.deletion_requests set note = 'deferred: open dispute' where id = p_request;
    return '{}';
  end if;
  select coalesce(array_agg(storage_path), '{}') into v_paths from public.evidence_objects where uploader_profile_id = r.profile_id;
  delete from public.evidence_objects where uploader_profile_id = r.profile_id;
  delete from public.order_messages where sender_profile_id = r.profile_id;
  delete from public.order_details where customer_profile_id = r.profile_id;
  delete from public.push_tokens where profile_id = r.profile_id;
  delete from public.assistant_availability where profile_id = r.profile_id;
  delete from public.wallet_link_challenges where profile_id = r.profile_id;
  delete from public.wallets where profile_id = r.profile_id;
  update public.orders set customer_profile_id = null where customer_profile_id = r.profile_id;
  update public.orders set assistant_profile_id = null where assistant_profile_id = r.profile_id;
  update public.orders set expected_assistant_profile_id = null where expected_assistant_profile_id = r.profile_id;
  update public.listings set lister_profile_id = null where lister_profile_id = r.profile_id;
  update public.profiles set display_name = null, privy_did = null, is_assistant = false, deleted_at = now() where id = r.profile_id;
  update public.deletion_requests set status = 'done', completed_at = now() where id = p_request;
  return v_paths;
end $$;

revoke execute on function public.purge_expired() from public, anon, authenticated;
revoke execute on function public.process_deletion_request(bigint) from public, anon, authenticated;
grant execute on function public.purge_expired() to service_role;
grant execute on function public.process_deletion_request(bigint) to service_role;

-- Schedule purge where pg_cron exists (hosted / local Supabase); skipped elsewhere.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('blockassist-purge-expired', '*/15 * * * *', 'select public.purge_expired()');
  end if;
end $$;
