-- S2: anyone could set is_assistant on themselves and call themselves "BlockAssist Support".

-- Approval is a service-role write.
revoke insert (is_assistant), update (is_assistant) on public.profiles from authenticated;

-- Losing the approval also stops an existing availability row from being refreshed.
drop policy availability_update_own on public.assistant_availability;
create policy availability_update_own on public.assistant_availability for update to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_assistant));

-- Ignores case, spacing, punctuation, accents and common look-alikes (Cyrillic, Greek, digits, and
-- I / l / 1, all read as "i", so the patterns below are written with i for l). Distinctive words are
-- refused anywhere in the name, even spaced out; short or common ones only as a separate word or as
-- the whole name ("Badminton Bob" is fine).
create or replace function public.is_reserved_name(p_name text) returns boolean
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  v_letters text := translate(lower(translate(regexp_replace(normalize(p_name, NFKD), '[\u0300-\u036f]', '', 'g'),
    'АаВЕеЅѕІіКкМмОоРрСсТтԁΑαΒΕεΙιΚκΜΝΟοΡρΤτ',
    'aabeessiikkmmooppccttdaabeeiikkmnoopptt')), 'l|!@$', 'iiias');
  v text;
  v_joined text;
begin
  -- once with digits kept ("admin 2"), once with digits read as letters ("supp0rt")
  foreach v in array array[v_letters, translate(v_letters, '01345', 'oieas')] loop
    v_joined := regexp_replace(v, '[^a-z0-9]', '', 'g');
    if v_joined ~ '(biockassist|support|moderator|administrator|mediator|heipdesk|customerservice|customercare)'
      or v_joined ~ '^(the|app)?(admin|mod|staff|officiai|security|safety|system|root|poiice|dispatch|dispatcher)(team|desk)?[0-9]*$'
      or v ~ '\y(admin|admins|mod|mods|staff|officiai|security|poiice|dispatcher)[0-9]*\y'
    then
      return true;
    end if;
  end loop;
  return false;
end $$;
revoke execute on function public.is_reserved_name(text) from public, anon, authenticated;

create or replace function public.profiles_check_name() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if public.is_reserved_name(new.display_name) then
    raise exception 'display name is reserved' using errcode = '23514';
  end if;
  return new;
end $$;
revoke execute on function public.profiles_check_name() from public, anon, authenticated;
-- Staff names are set by the service role; clients (a request with a user JWT) cannot take them.
create trigger profiles_check_name before insert or update of display_name on public.profiles
  for each row when (current_user = 'authenticated') execute function public.profiles_check_name();
