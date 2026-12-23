-- S5: any signed-in user could poll the ~5 km cell of every available assistant. Clients now see only
-- their own row; matching runs on the server.

drop policy availability_read_live on public.assistant_availability;
create policy availability_read_own on public.assistant_availability for select to authenticated using (profile_id = auth.uid());

-- Approved, live assistants in the given cells (the caller passes the pickup cell and its neighbours).
create or replace function public.match_assistants(p_cells text[], p_limit int default 20) returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select a.profile_id
  from public.assistant_availability a join public.profiles p on p.id = a.profile_id
  where a.geohash5 = any (p_cells) and a.available and a.expires_at > now() and p.is_assistant and p.deleted_at is null
  order by a.updated_at desc
  limit p_limit;
$$;
revoke execute on function public.match_assistants(text[], int) from public, anon, authenticated;
grant execute on function public.match_assistants(text[], int) to service_role;
