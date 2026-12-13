-- Subset of pgTAP for running supabase/tests/*.test.sql under PGlite (no pgtap extension there).
-- Covers: plan, ok, is, isnt, throws_like, lives_ok, finish.
create schema if not exists tap;
create table if not exists tap.results (n serial primary key, ok boolean not null, description text);
create table if not exists tap.planned (n int);
grant usage on schema tap to public;

create or replace function public.plan(n int) returns text language plpgsql security definer as $$
begin
  delete from tap.results; delete from tap.planned; insert into tap.planned values (n);
  return '1..' || n;
end $$;

create or replace function public._record(p_ok boolean, p_desc text) returns text language plpgsql security definer as $$
begin
  insert into tap.results (ok, description) values (coalesce(p_ok, false), p_desc);
  return case when coalesce(p_ok, false) then 'ok' else 'not ok' end || ' - ' || coalesce(p_desc, '');
end $$;

create or replace function public.ok(p boolean, d text) returns text language sql as $$ select public._record(p, d) $$;
create or replace function public.is(a anyelement, b anyelement, d text) returns text language plpgsql as $$
begin
  if a is distinct from b then return public._record(false, d || ' (have ' || coalesce(a::text, 'NULL') || ', want ' || coalesce(b::text, 'NULL') || ')'); end if;
  return public._record(true, d);
end $$;
create or replace function public.isnt(a anyelement, b anyelement, d text) returns text language sql as $$ select public._record(a is distinct from b, d) $$;

create or replace function public.throws_like(q text, pattern text, d text) returns text language plpgsql as $$
begin
  execute q;
  return public._record(false, d || ' (no error)');
exception when others then
  if sqlerrm like pattern then return public._record(true, d); end if;
  return public._record(false, d || ' (error: ' || sqlerrm || ')');
end $$;

create or replace function public.lives_ok(q text, d text) returns text language plpgsql as $$
begin
  execute q;
  return public._record(true, d);
exception when others then
  return public._record(false, d || ' (error: ' || sqlerrm || ')');
end $$;

create or replace function public.finish() returns setof text language sql security definer as $$
  select 'not ok ' || n || ' - ' || coalesce(description, '') from tap.results where not ok
  union all
  select '# planned ' || p.n || ' ran ' || (select count(*) from tap.results) from tap.planned p
  where p.n <> (select count(*) from tap.results);
$$;
grant execute on function public.plan(int), public._record(boolean, text), public.ok(boolean, text),
  public.is(anyelement, anyelement, text), public.isnt(anyelement, anyelement, text),
  public.throws_like(text, text, text), public.lives_ok(text, text), public.finish() to public;
grant all on tap.results, tap.planned to public;
grant usage on all sequences in schema tap to public;
