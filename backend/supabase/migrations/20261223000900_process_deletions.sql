-- S9: deletion requests were never processed. A job now runs them hourly in the database; the files
-- they leave behind are orphans that the retention edge function removes (orphan_evidence, S7).

-- Same as before, plus: a dispute defers it from the moment the escrow is disputed (not only once a
-- case is open) and is found by escrow key; listing descriptions and blocks are deleted; the returned
-- paths include files that have no metadata row.
create or replace function public.process_deletion_request(p_request bigint) returns text[]
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  r public.deletion_requests;
  v_paths text[];
begin
  select * into r from public.deletion_requests where id = p_request and status = 'pending' for update;
  if not found then raise exception 'no pending deletion request %', p_request; end if;
  if exists (
    select 1 from public.orders o left join public.disputes d on d.escrow_pda = o.escrow_pda
    where (d.status = 'opened' or o.state = 'disputed')
      and r.profile_id in (o.customer_profile_id, o.assistant_profile_id, o.expected_assistant_profile_id)
  ) then
    update public.deletion_requests set note = 'deferred: open dispute' where id = p_request;
    return '{}';
  end if;
  select coalesce(array_agg(name), '{}') into v_paths from storage.objects
  where bucket_id = 'evidence' and split_part(name, '/', 2) = r.profile_id::text;
  delete from public.evidence_objects where uploader_profile_id = r.profile_id;
  delete from public.order_messages where sender_profile_id = r.profile_id;
  delete from public.order_details where customer_profile_id = r.profile_id;
  delete from public.listing_details where lister_profile_id = r.profile_id;
  delete from public.user_blocks where r.profile_id in (blocker_profile_id, blocked_profile_id);
  delete from public.push_tokens where profile_id = r.profile_id;
  delete from public.assistant_availability where profile_id = r.profile_id;
  delete from public.wallet_link_challenges where profile_id = r.profile_id;
  delete from public.wallets where profile_id = r.profile_id;
  update public.orders set customer_profile_id = null where customer_profile_id = r.profile_id;
  update public.orders set assistant_profile_id = null where assistant_profile_id = r.profile_id;
  update public.orders set expected_assistant_profile_id = null where expected_assistant_profile_id = r.profile_id;
  update public.listings set lister_profile_id = null where lister_profile_id = r.profile_id;
  update public.profiles set display_name = null, privy_did = null, is_assistant = false, deleted_at = now() where id = r.profile_id;
  update public.deletion_requests set status = 'done', completed_at = now(), note = null where id = p_request;
  return v_paths;
end $$;

-- Every pending request; a failing or deferred one stays pending and does not stop the others.
create or replace function public.process_pending_deletions() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id bigint;
  v_failed int := 0;
begin
  for v_id in select id from public.deletion_requests where status = 'pending' order by id for update skip locked loop
    begin
      perform public.process_deletion_request(v_id);
    exception when others then
      v_failed := v_failed + 1;
      update public.deletion_requests set note = 'failed: ' || sqlstate where id = v_id;
    end;
  end loop;
  return jsonb_build_object('failed', v_failed,
    'pending', (select count(*) from public.deletion_requests where status = 'pending'));
end $$;

-- Calls the retention edge function. Needs pg_net and the Vault secrets project_url and cron_secret
-- (same value as CRON_SECRET); returns null and does nothing without them.
create or replace function public.invoke_retention() returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_url text;
  v_secret text;
  v_request bigint;
begin
  if to_regclass('vault.decrypted_secrets') is null or to_regnamespace('net') is null then return null; end if;
  execute 'select max(decrypted_secret) filter (where name = ''project_url''), max(decrypted_secret) filter (where name = ''cron_secret'') from vault.decrypted_secrets'
    into v_url, v_secret;
  if v_url is null or v_secret is null then return null; end if;
  execute 'select net.http_post(url := $1, headers := $2)'
    into v_request
    using v_url || '/functions/v1/retention', jsonb_build_object('content-type', 'application/json', 'x-cron-secret', v_secret);
  return v_request;
end $$;

revoke execute on function public.process_pending_deletions(), public.invoke_retention() from public, anon, authenticated;
grant execute on function public.process_pending_deletions(), public.invoke_retention() to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('blockassist-deletions', '7 * * * *', 'select public.process_pending_deletions()');
    perform cron.schedule('blockassist-retention', '12 * * * *', 'select public.invoke_retention()');
  end if;
end $$;
