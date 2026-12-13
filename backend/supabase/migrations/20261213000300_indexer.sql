-- Indexer projection. The edge function decodes events and calls ingest_chain_event once per event.
-- Idempotent: chain_events (signature, event_index) is the ledger; a duplicate is a no-op.
-- Ordering-safe: an EscrowEvent / ListingEvent applies only when its `from` equals the mirrored
-- state, otherwise it waits in chain_events (applied = false) until the missing event arrives.

create or replace function public.ts_or_null(p jsonb) returns timestamptz
language sql immutable as $$
  select case when p is null or p = 'null'::jsonb or (p #>> '{}')::bigint = 0 then null
              else to_timestamp((p #>> '{}')::double precision) end;
$$;

create or replace function public.apply_escrow_events(p_escrow text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.chain_events;
  o public.orders;
  v_applied int := 0;
  v_progress boolean := true;
  v_to public.escrow_state;
  v_time timestamptz;
begin
  if p_escrow is null then return 0; end if;
  while v_progress loop
    v_progress := false;
    select * into o from public.orders where escrow_pda = p_escrow for update;
    if not found then return v_applied; end if;
    for e in
      select * from public.chain_events
      where escrow_pda = p_escrow and not applied
      order by slot, signature, event_index
    loop
      v_time := coalesce(e.block_time, now());
      if e.name = 'EscrowEvent' then
        if (e.data ->> 'from') = 'initialized' and (e.data ->> 'to') = 'initialized' then
          null; -- creation, handled at insert
        elsif (e.data ->> 'from')::public.escrow_state <> o.state then
          continue; -- out of order: wait for the missing transition
        else
          v_to := (e.data ->> 'to')::public.escrow_state;
          update public.orders set
            state = v_to,
            funded_at = case when v_to = 'funded' then v_time else funded_at end,
            accepted_at = case when v_to = 'in_progress' then v_time else accepted_at end,
            assistant_wallet = case when v_to = 'in_progress' then e.data ->> 'actor' else assistant_wallet end,
            assistant_profile_id = case when v_to = 'in_progress' then public.wallet_profile(e.data ->> 'actor') else assistant_profile_id end,
            delivered_at = case when v_to = 'awaiting_acceptance' then v_time else delivered_at end,
            disputed_at = case when v_to = 'disputed' then v_time else disputed_at end,
            resolved_at = case when v_to in ('completed', 'refunded', 'cancelled') then v_time else resolved_at end,
            closed_at = case when v_to = 'cancelled' then v_time else closed_at end,
            last_slot = greatest(last_slot, e.slot),
            last_signature = case when e.slot >= last_slot then e.signature else last_signature end,
            state_hint = case when state_hint_slot is null or state_hint_slot <= e.slot then null else state_hint end,
            state_hint_slot = case when state_hint_slot is null or state_hint_slot <= e.slot then null else state_hint_slot end,
            state_hint_at = case when state_hint_slot is null or state_hint_slot <= e.slot then null else state_hint_at end
          where escrow_pda = p_escrow;
        end if;
      elsif e.name = 'EscrowFunded' then
        update public.orders set amount_usdc_base = (e.data ->> 'amount')::bigint where escrow_pda = p_escrow;
      elsif e.name = 'EscrowDelivered' then
        update public.orders set deliverable_hash = e.data ->> 'deliverable_hash',
          finalize_eligible_at = public.ts_or_null(e.data -> 'finalize_eligible_at') where escrow_pda = p_escrow;
      elsif e.name = 'EscrowFinalized' then
        update public.orders set finalize_mode = (e.data ->> 'mode')::public.finalize_mode,
          refund_customer = false, payout_amount_usdc_base = (e.data ->> 'amount')::bigint where escrow_pda = p_escrow;
      elsif e.name = 'EscrowDisputed' then
        update public.orders set resolve_deadline = public.ts_or_null(e.data -> 'resolve_deadline') where escrow_pda = p_escrow;
      elsif e.name = 'EscrowResolved' then
        update public.orders set refund_customer = (e.data ->> 'refund_customer')::boolean,
          payout_amount_usdc_base = (e.data ->> 'amount')::bigint where escrow_pda = p_escrow;
      elsif e.name in ('EscrowRefunded', 'EscrowReclaimed') then
        update public.orders set refund_customer = true, payout_amount_usdc_base = (e.data ->> 'amount')::bigint where escrow_pda = p_escrow;
      elsif e.name = 'EscrowClosed' then
        update public.orders set closed_at = v_time where escrow_pda = p_escrow;
      end if;
      update public.chain_events set applied = true, applied_at = now()
      where signature = e.signature and event_index = e.event_index;
      v_applied := v_applied + 1;
      v_progress := true;
      exit; -- re-read the order row and rescan from the oldest pending event
    end loop;
  end loop;
  return v_applied;
end $$;

create or replace function public.apply_listing_events(p_listing text) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  e public.chain_events;
  l public.listings;
  v_applied int := 0;
  v_progress boolean := true;
  v_to public.listing_state;
begin
  if p_listing is null then return 0; end if;
  while v_progress loop
    v_progress := false;
    select * into l from public.listings where listing_pda = p_listing for update;
    if not found then return v_applied; end if;
    for e in
      select * from public.chain_events where listing_pda = p_listing and not applied
      order by slot, signature, event_index
    loop
      if e.name = 'ListingEvent' then
        if (e.data ->> 'from') = 'open' and (e.data ->> 'to') = 'open' then
          null;
        elsif (e.data ->> 'from')::public.listing_state <> l.state then
          continue;
        else
          v_to := (e.data ->> 'to')::public.listing_state;
          update public.listings set state = v_to,
            accepted_at = case when v_to = 'accepted' then coalesce(e.block_time, now()) else accepted_at end,
            last_slot = greatest(last_slot, e.slot),
            last_signature = case when e.slot >= last_slot then e.signature else last_signature end
          where listing_pda = p_listing;
        end if;
      elsif e.name = 'ListingAccepted' then
        update public.listings set taker = e.data ->> 'taker' where listing_pda = p_listing;
      end if;
      update public.chain_events set applied = true, applied_at = now()
      where signature = e.signature and event_index = e.event_index;
      v_applied := v_applied + 1;
      v_progress := true;
      exit;
    end loop;
  end loop;
  return v_applied;
end $$;

create or replace function public.apply_dispute_event(e public.chain_events) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_escrow text := e.data ->> 'escrow';
begin
  if e.name = 'CaseOpened' then
    insert into public.disputes (escrow_pda, order_uuid, opener_wallet, bond_amount_usdc_base, opened_at,
      evidence_deadline, ruling_deadline, collateral_locked, status, last_slot, last_signature)
    values (v_escrow, (select id from public.orders where escrow_pda = v_escrow), e.data ->> 'opener',
      (e.data ->> 'bond_amount')::bigint, coalesce(e.block_time, now()),
      public.ts_or_null(e.data -> 'evidence_deadline'), public.ts_or_null(e.data -> 'ruling_deadline'),
      (e.data ->> 'collateral_locked')::boolean, 'opened', e.slot, e.signature)
    on conflict (escrow_pda) do update set
      -- a case can be re-opened only after the previous one closed; take the newer one
      opener_wallet = excluded.opener_wallet, bond_amount_usdc_base = excluded.bond_amount_usdc_base,
      opened_at = excluded.opened_at, evidence_deadline = excluded.evidence_deadline,
      ruling_deadline = excluded.ruling_deadline, collateral_locked = excluded.collateral_locked,
      status = 'opened', refund_customer = null, winner_wallet = null, mediator_wallet = null,
      customer_evidence_hash = null, assistant_evidence_hash = null,
      last_slot = excluded.last_slot, last_signature = excluded.last_signature
    where public.disputes.last_slot < excluded.last_slot;
  elsif e.name = 'EvidenceSubmitted' then
    update public.disputes set
      customer_evidence_hash = case when (e.data ->> 'party')::int = 0 then e.data ->> 'evidence_hash' else customer_evidence_hash end,
      assistant_evidence_hash = case when (e.data ->> 'party')::int = 1 then e.data ->> 'evidence_hash' else assistant_evidence_hash end,
      last_slot = greatest(last_slot, e.slot)
    where escrow_pda = v_escrow;
  elsif e.name = 'CaseRuled' then
    update public.disputes set status = 'ruled', refund_customer = (e.data ->> 'refund_customer')::boolean,
      winner_wallet = e.data ->> 'winner', mediator_wallet = e.data ->> 'mediator',
      last_slot = greatest(last_slot, e.slot), last_signature = e.signature
    where escrow_pda = v_escrow;
  elsif e.name = 'CaseExpired' then
    update public.disputes set status = 'expired', bond_refunded_usdc_base = (e.data ->> 'bond_refunded')::bigint,
      last_slot = greatest(last_slot, e.slot), last_signature = e.signature
    where escrow_pda = v_escrow;
  end if;
  update public.chain_events set applied = true, applied_at = now()
  where signature = e.signature and event_index = e.event_index;
end $$;

create or replace function public.ingest_chain_event(p jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prog text := p ->> 'program';
  v_name text := p ->> 'name';
  v_data jsonb := coalesce(p -> 'data', '{}');
  v_keys text[] := coalesce(array(select jsonb_array_elements_text(p -> 'account_keys')), '{}');
  v_escrow text := p ->> 'escrow_pda';
  v_listing text := p ->> 'listing_pda';
  v_acct jsonb := p -> 'account';
  v_time timestamptz := public.ts_or_null(p -> 'block_time');
  v_row public.chain_events;
begin
  if v_prog = 'escrow' and v_escrow is null then
    select o.escrow_pda into v_escrow from public.orders o
    where o.order_id = v_data ->> 'order_id' and o.escrow_pda = any (v_keys) limit 1;
  elsif v_prog = 'dispute' then
    v_escrow := v_data ->> 'escrow';
  elsif v_prog = 'marketplace' and v_listing is null then
    select l.listing_pda into v_listing from public.listings l
    where l.listing_id = v_data ->> 'listing_id' and l.listing_pda = any (v_keys) limit 1;
  end if;

  insert into public.chain_events (signature, event_index, slot, block_time, program, name, data, account_keys, escrow_pda, listing_pda)
  values (p ->> 'signature', (p ->> 'event_index')::int, (p ->> 'slot')::bigint, v_time, v_prog, v_name, v_data, v_keys,
          case when v_prog in ('escrow', 'dispute') then v_escrow end,
          case when v_prog = 'marketplace' then v_listing end)
  on conflict (signature, event_index) do nothing
  returning * into v_row;
  if v_row.signature is null then return 'duplicate'; end if;

  if v_prog = 'escrow' and v_name = 'EscrowEvent' and v_data ->> 'from' = 'initialized' and v_data ->> 'to' = 'initialized' then
    if v_escrow is null then raise exception 'escrow init event without escrow_pda'; end if;
    insert into public.orders (escrow_pda, order_id, customer_wallet, customer_profile_id,
      expected_assistant_wallet, expected_assistant_profile_id, listing_id, amount_usdc_base, usdc_mint,
      order_hash, terms_hash, state, created_at_chain, last_slot, last_signature)
    values (v_escrow, v_data ->> 'order_id', v_data ->> 'actor', public.wallet_profile(v_data ->> 'actor'),
      v_acct ->> 'expected_assistant', public.wallet_profile(v_acct ->> 'expected_assistant'),
      v_acct ->> 'listing_id', (v_acct ->> 'amount')::bigint, v_acct ->> 'usdc_mint',
      v_acct ->> 'order_hash', v_acct ->> 'terms_hash', 'initialized', v_time, v_row.slot, v_row.signature)
    on conflict (escrow_pda) do nothing;
    -- events seen before this order existed (missed or reordered init) can now be resolved
    update public.chain_events c set escrow_pda = v_escrow
    where c.escrow_pda is null and c.program = 'escrow' and c.data ->> 'order_id' = v_data ->> 'order_id'
      and v_escrow = any (c.account_keys);
  end if;

  if v_prog = 'marketplace' and v_name = 'ListingEvent' and v_data ->> 'from' = 'open' and v_data ->> 'to' = 'open' then
    if v_listing is null then raise exception 'listing create event without listing_pda'; end if;
    insert into public.listings (listing_pda, listing_id, lister_wallet, lister_profile_id, title, price_usdc_base,
      terms_hash, usdc_mint, state, created_at_chain, expires_at, last_slot, last_signature)
    values (v_listing, v_data ->> 'listing_id', v_data ->> 'actor', public.wallet_profile(v_data ->> 'actor'),
      v_acct ->> 'title', (v_acct ->> 'price_usdc_base')::bigint, v_acct ->> 'terms_hash', v_acct ->> 'usdc_mint',
      'open', v_time, public.ts_or_null(v_acct -> 'expires_at'), v_row.slot, v_row.signature)
    on conflict (listing_pda) do nothing;
    update public.chain_events c set listing_pda = v_listing
    where c.listing_pda is null and c.program = 'marketplace' and c.data ->> 'listing_id' = v_data ->> 'listing_id'
      and v_listing = any (c.account_keys);
  end if;

  if v_prog = 'escrow' then
    perform public.apply_escrow_events(v_escrow);
  elsif v_prog = 'marketplace' then
    perform public.apply_listing_events(v_listing);
  elsif v_prog = 'dispute' then
    perform public.apply_dispute_event(v_row);
  end if;
  return 'inserted';
end $$;

-- confirmed-commitment hint for the UI. Never changes `state`.
create or replace function public.set_state_hint(p jsonb) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_keys text[] := coalesce(array(select jsonb_array_elements_text(p -> 'account_keys')), '{}');
  v_slot bigint := (p ->> 'slot')::bigint;
begin
  update public.orders o set state_hint = (p ->> 'state')::public.escrow_state, state_hint_slot = v_slot, state_hint_at = now()
  where o.order_id = p ->> 'order_id' and o.escrow_pda = any (v_keys)
    and v_slot > o.last_slot and v_slot > coalesce(o.state_hint_slot, 0);
  return found;
end $$;

create or replace function public.get_indexer_cursor(p_program text) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select last_signature from public.indexer_cursors where program_id = p_program;
$$;

create or replace function public.set_indexer_cursor(p_program text, p_signature text, p_slot bigint) returns void
language sql security definer set search_path = public, pg_temp as $$
  insert into public.indexer_cursors (program_id, last_signature, last_slot) values (p_program, p_signature, p_slot)
  on conflict (program_id) do update set last_signature = excluded.last_signature, last_slot = excluded.last_slot, updated_at = now()
  where public.indexer_cursors.last_slot <= excluded.last_slot;
$$;
