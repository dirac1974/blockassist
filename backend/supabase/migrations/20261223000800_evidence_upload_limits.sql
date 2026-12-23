-- S7: evidence uploads had no cap, stayed open after the order ended and accepted any file name.

-- True for <order uuid>/<caller uuid>/<sha256> while the order can take evidence, up to 30 files per
-- uploader and order. Re-uploading an existing path is not counted, so a retry still answers "exists".
create or replace function public.can_upload_evidence(p_name text) returns boolean
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_order text := split_part(p_name, '/', 1);
  v_uploader text := split_part(p_name, '/', 2);
begin
  if p_name !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[0-9a-f-]{36}/[0-9a-f]{64}$'
    or v_uploader is distinct from auth.uid()::text
    or not public.is_order_party(v_order::uuid)
    or not exists (select 1 from public.orders o where o.id = v_order::uuid and o.state in ('in_progress', 'awaiting_acceptance', 'disputed'))
  then
    return false;
  end if;
  return (select count(*) from storage.objects s
    where s.bucket_id = 'evidence' and s.name like v_order || '/' || v_uploader || '/%' and s.name <> p_name) < 30;
end $$;
revoke execute on function public.can_upload_evidence(text) from public, anon;
grant execute on function public.can_upload_evidence(text) to authenticated;

drop policy evidence_objects_insert on storage.objects;
create policy evidence_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and public.can_upload_evidence(name));

-- Files without a metadata row: uploads that were never recorded (after a day) and everything left by
-- deleted accounts. The retention edge function removes them through the Storage API.
create or replace function public.orphan_evidence(p_limit int default 100) returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select s.name from storage.objects s
  where s.bucket_id = 'evidence'
    and not exists (select 1 from public.evidence_objects e where e.storage_path = s.name)
    and (
      s.created_at < now() - interval '1 day'
      or exists (select 1 from public.profiles p where p.id::text = split_part(s.name, '/', 2) and p.deleted_at is not null)
    )
  order by s.created_at
  limit p_limit;
$$;
revoke execute on function public.orphan_evidence(int) from public, anon, authenticated;
grant execute on function public.orphan_evidence(int) to service_role;
