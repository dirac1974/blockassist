-- Helpers, triggers, notification outbox, audit, rate limiting.

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders for each row execute function public.touch_updated_at();
create trigger listings_touch before update on public.listings for each row execute function public.touch_updated_at();
create trigger disputes_touch before update on public.disputes for each row execute function public.touch_updated_at();

-- The Privy DID comes from the verified JWT, never from the client body.
create or replace function public.profiles_set_identity() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' then
    new.privy_did := coalesce(auth.jwt() ->> 'privy_did', new.privy_did);
  end if;
  return new;
end $$;
create trigger profiles_identity before insert on public.profiles for each row execute function public.profiles_set_identity();

create or replace function public.is_staff(p_role public.staff_role) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.staff_roles s where s.profile_id = auth.uid() and s.role = p_role);
$$;

create or replace function public.wallet_profile(p_address text) returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select w.profile_id from public.wallets w where w.address = p_address;
$$;

-- Party = customer, or the assistant (accepted, else the expected assistant of the listing).
create or replace function public.is_order_party(p_order uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.orders o
    where o.id = p_order
      and auth.uid() is not null
      and auth.uid() in (o.customer_profile_id, coalesce(o.assistant_profile_id, o.expected_assistant_profile_id))
  );
$$;

create or replace function public.is_order_party_path(p_folder text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_folder ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then public.is_order_party(p_folder::uuid)
    else false
  end;
$$;

-- Fixed-window counter. Returns false once p_max is exceeded in the current window.
create or replace function public.hit_rate_limit(p_key text, p_max int, p_window_seconds int) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_start timestamptz := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  v_count int;
begin
  insert into public.rate_limits as r (key, window_start, count) values (p_key, v_start, 1)
  on conflict (key, window_start) do update set count = r.count + 1
  returning r.count into v_count;
  return v_count <= p_max;
end $$;

-- Audit: who touched which row and which columns changed (names only).
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  v_old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  v_key text := coalesce(v_new, v_old) ->> tg_argv[0];
  v_changed text[];
  v_detail jsonb := '{}';
begin
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into v_changed
    from jsonb_object_keys(v_new) k
    where k <> 'updated_at' and (v_new -> k) is distinct from (v_old -> k);
    if v_changed is null then return new; end if;
    v_detail := jsonb_build_object('changed', to_jsonb(v_changed));
  end if;
  if tg_table_name in ('orders', 'disputes') and v_new ? 'state' then
    v_detail := v_detail || jsonb_build_object('state', v_new -> 'state');
  end if;
  if tg_table_name = 'disputes' then
    v_detail := v_detail || jsonb_build_object('status', v_new -> 'status');
  end if;
  insert into public.audit_log (actor, action, table_name, row_key, detail)
  values (auth.uid(), lower(tg_op), tg_table_name, v_key, v_detail);
  return coalesce(new, old);
end $$;

create trigger profiles_audit after insert or update or delete on public.profiles for each row execute function public.audit_row('id');
create trigger wallets_audit after insert or update or delete on public.wallets for each row execute function public.audit_row('address');
create trigger staff_roles_audit after insert or update or delete on public.staff_roles for each row execute function public.audit_row('profile_id');
create trigger orders_audit after insert or update on public.orders for each row execute function public.audit_row('escrow_pda');
create trigger disputes_audit after insert or update on public.disputes for each row execute function public.audit_row('escrow_pda');
create trigger evidence_audit after insert or delete on public.evidence_objects for each row execute function public.audit_row('id');
create trigger deletion_requests_audit after insert or update on public.deletion_requests for each row execute function public.audit_row('id');

-- Linking a wallet back-fills profile ids on mirrored rows that arrived before the link.
create or replace function public.wallets_backfill() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.orders set customer_profile_id = new.profile_id where customer_wallet = new.address and customer_profile_id is null;
  update public.orders set expected_assistant_profile_id = new.profile_id where expected_assistant_wallet = new.address and expected_assistant_profile_id is null;
  update public.orders set assistant_profile_id = new.profile_id where assistant_wallet = new.address and assistant_profile_id is null;
  update public.listings set lister_profile_id = new.profile_id where lister_wallet = new.address and lister_profile_id is null;
  return new;
end $$;
create trigger wallets_backfill after insert on public.wallets for each row execute function public.wallets_backfill();

-- Notifications: one outbox row per recipient; the notify edge function drains the outbox.
create or replace function public.enqueue(p_profile uuid, p_kind text, p_order uuid) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.notification_outbox (profile_id, kind, order_uuid)
  select p_profile, p_kind, p_order where p_profile is not null;
$$;

create or replace function public.orders_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_assistant uuid := coalesce(new.assistant_profile_id, new.expected_assistant_profile_id);
  v_kind text := 'order.' || new.state::text;
begin
  if tg_op = 'UPDATE' and new.state is not distinct from old.state then return new; end if;
  case new.state
    when 'funded' then perform public.enqueue(v_assistant, v_kind, new.id);
    when 'in_progress', 'awaiting_acceptance' then perform public.enqueue(new.customer_profile_id, v_kind, new.id);
    when 'cancelled' then perform public.enqueue(v_assistant, v_kind, new.id);
    when 'completed', 'disputed', 'refunded' then
      perform public.enqueue(new.customer_profile_id, v_kind, new.id);
      perform public.enqueue(v_assistant, v_kind, new.id);
    else null;
  end case;
  return new;
end $$;
create trigger orders_notify after insert or update of state on public.orders for each row execute function public.orders_notify();

create or replace function public.disputes_notify() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders;
begin
  if new.order_uuid is null then return new; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status then return new; end if;
  if new.status not in ('opened', 'ruled') then return new; end if;
  select * into o from public.orders where id = new.order_uuid;
  perform public.enqueue(o.customer_profile_id, 'dispute.' || new.status::text, o.id);
  perform public.enqueue(coalesce(o.assistant_profile_id, o.expected_assistant_profile_id), 'dispute.' || new.status::text, o.id);
  return new;
end $$;
create trigger disputes_notify after insert or update of status on public.disputes for each row execute function public.disputes_notify();

-- Chat: 30 messages per sender per minute; notify the other party.
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.hit_rate_limit('msg:' || new.sender_profile_id::text, 30, 60) then
    raise exception 'rate limit: too many messages' using errcode = 'P0429';
  end if;
  return new;
end $$;
create trigger order_messages_rate before insert on public.order_messages for each row execute function public.messages_before_insert();

create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  o public.orders;
  v_other uuid;
begin
  select * into o from public.orders where id = new.order_uuid;
  v_other := case when new.sender_profile_id = o.customer_profile_id
                  then coalesce(o.assistant_profile_id, o.expected_assistant_profile_id)
                  else o.customer_profile_id end;
  perform public.enqueue(v_other, 'message.new', o.id);
  return new;
end $$;
create trigger order_messages_notify after insert on public.order_messages for each row execute function public.messages_after_insert();

-- Evidence uploads: 20 per uploader per hour.
create or replace function public.evidence_before_insert() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.hit_rate_limit('evidence:' || new.uploader_profile_id::text, 20, 3600) then
    raise exception 'rate limit: too many evidence uploads' using errcode = 'P0429';
  end if;
  return new;
end $$;
create trigger evidence_rate before insert on public.evidence_objects for each row execute function public.evidence_before_insert();
