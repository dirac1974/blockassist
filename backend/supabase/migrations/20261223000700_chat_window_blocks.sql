-- S6: chat stayed open forever after an order ended. It now closes 24 h after the order settles, and
-- either party can block the other at any time.

create table public.user_blocks (
  blocker_profile_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  blocked_profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_profile_id, blocked_profile_id),
  check (blocker_profile_id <> blocked_profile_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_profile_id);
alter table public.user_blocks enable row level security;
revoke all on public.user_blocks from anon, authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
-- The blocked person cannot see the row.
create policy user_blocks_own on public.user_blocks for all to authenticated
  using (blocker_profile_id = auth.uid()) with check (blocker_profile_id = auth.uid());

create or replace function public.can_message(p_order uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_order_party(p_order) and exists (
    select 1 from public.orders o
    where o.id = p_order
      and (
        o.state in ('funded', 'in_progress', 'awaiting_acceptance', 'disputed')
        or (o.state in ('completed', 'refunded') and o.resolved_at > now() - interval '24 hours')
      )
      and not exists (
        select 1 from public.user_blocks b
        where (b.blocker_profile_id, b.blocked_profile_id) in (
          (o.customer_profile_id, coalesce(o.assistant_profile_id, o.expected_assistant_profile_id)),
          (coalesce(o.assistant_profile_id, o.expected_assistant_profile_id), o.customer_profile_id))
      )
  );
$$;
revoke execute on function public.can_message(uuid) from public, anon;
grant execute on function public.can_message(uuid) to authenticated;

drop policy messages_insert_party on public.order_messages;
create policy messages_insert_party on public.order_messages for insert to authenticated
  with check (sender_profile_id = auth.uid() and public.can_message(order_uuid));
