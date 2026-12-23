-- The contracts emit with emit_cpi! and every escrow / listing event now carries its account key
-- (data.escrow, data.listing), so nothing is resolved from order_id + transaction account keys any more.

drop index public.chain_events_orphans_idx;
alter table public.chain_events drop column account_keys;

create or replace function public.ingest_chain_event(p jsonb) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_prog text := p ->> 'program';
  v_name text := p ->> 'name';
  v_data jsonb := coalesce(p -> 'data', '{}');
  v_escrow text := case when v_prog in ('escrow', 'dispute') then v_data ->> 'escrow' end;
  v_listing text := case when v_prog = 'marketplace' then v_data ->> 'listing' end;
  v_acct jsonb := p -> 'account';
  v_time timestamptz := public.ts_or_null(p -> 'block_time');
  v_row public.chain_events;
  -- Program-wide events: kept in the ledger, nothing to project.
  v_config boolean := v_name in ('AdminProposed', 'AdminChanged', 'PauseChanged', 'FeeTreasuryChanged', 'MediatorChanged');
begin
  if not v_config and coalesce(v_escrow, v_listing) is null then
    raise exception '% event % carries no escrow or listing key', v_prog, v_name;
  end if;

  insert into public.chain_events (signature, event_index, slot, block_time, program, name, data, escrow_pda, listing_pda, applied, applied_at)
  values (p ->> 'signature', (p ->> 'event_index')::int, (p ->> 'slot')::bigint, v_time, v_prog, v_name, v_data,
          v_escrow, v_listing, v_config, case when v_config then now() end)
  on conflict (signature, event_index) do nothing
  returning * into v_row;
  if v_row.signature is null then return 'duplicate'; end if;
  if v_config then return 'inserted'; end if;

  if v_prog = 'escrow' then
    if v_name = 'EscrowEvent' and v_data ->> 'from' = 'initialized' and v_data ->> 'to' = 'initialized' then
      insert into public.orders (escrow_pda, order_id, customer_wallet, customer_profile_id,
        expected_assistant_wallet, expected_assistant_profile_id, listing_id, amount_usdc_base, usdc_mint,
        order_hash, terms_hash, state, created_at_chain, last_slot, last_signature)
      values (v_escrow, v_data ->> 'order_id', v_data ->> 'actor', public.wallet_profile(v_data ->> 'actor'),
        v_acct ->> 'expected_assistant', public.wallet_profile(v_acct ->> 'expected_assistant'),
        v_acct ->> 'listing_id', (v_acct ->> 'amount')::bigint, v_acct ->> 'usdc_mint',
        v_acct ->> 'order_hash', v_acct ->> 'terms_hash', 'initialized', v_time, v_row.slot, v_row.signature)
      on conflict (escrow_pda) do nothing;
    end if;
    perform public.apply_escrow_events(v_escrow);
  elsif v_prog = 'marketplace' then
    if v_name = 'ListingEvent' and v_data ->> 'from' = 'open' and v_data ->> 'to' = 'open' then
      insert into public.listings (listing_pda, listing_id, lister_wallet, lister_profile_id, title, price_usdc_base,
        terms_hash, usdc_mint, state, created_at_chain, expires_at, last_slot, last_signature)
      values (v_listing, v_data ->> 'listing_id', v_data ->> 'actor', public.wallet_profile(v_data ->> 'actor'),
        v_acct ->> 'title', (v_acct ->> 'price_usdc_base')::bigint, v_acct ->> 'terms_hash', v_acct ->> 'usdc_mint',
        'open', v_time, public.ts_or_null(v_acct -> 'expires_at'), v_row.slot, v_row.signature)
      on conflict (listing_pda) do nothing;
    end if;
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
  v_slot bigint := (p ->> 'slot')::bigint;
begin
  update public.orders o set state_hint = (p ->> 'state')::public.escrow_state, state_hint_slot = v_slot, state_hint_at = now()
  where o.escrow_pda = p ->> 'escrow_pda' and v_slot > o.last_slot and v_slot > coalesce(o.state_hint_slot, 0);
  return found;
end $$;
