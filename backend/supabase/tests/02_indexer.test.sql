-- Indexer projection: idempotency, ordering, finality hints, notifications, disputes, retention. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

-- Fixtures (fake data only). Profiles: A customer, B assistant, C customer, D assistant, M mediator.
insert into public.profiles (id, display_name, is_assistant) values
  ('00000000-0000-4000-8000-00000000000a', 'Alice (fake)', false),
  ('00000000-0000-4000-8000-00000000000b', 'Bob (fake)', true),
  ('00000000-0000-4000-8000-00000000000c', 'Carol (fake)', false),
  ('00000000-0000-4000-8000-00000000000d', 'Dave (fake)', true),
  ('00000000-0000-4000-8000-0000000000ee', 'Mia (fake mediator)', false);
insert into public.staff_roles (profile_id, role, granted_by) values ('00000000-0000-4000-8000-0000000000ee', 'mediator', 'test');
insert into public.wallets (address, profile_id) values
  ('WaA1ice111111111111111111111111111111111111', '00000000-0000-4000-8000-00000000000a'),
  ('WaBob11111111111111111111111111111111111111', '00000000-0000-4000-8000-00000000000b'),
  ('WaCaro1111111111111111111111111111111111111', '00000000-0000-4000-8000-00000000000c'),
  ('WaDave1111111111111111111111111111111111111', '00000000-0000-4000-8000-00000000000d');

create function pg_temp.ev(p_sig text, p_idx int, p_slot bigint, p_prog text, p_name text, p_data jsonb, p_keys text[], p_extra jsonb default '{}')
returns text language sql as $$
  select public.ingest_chain_event(jsonb_build_object(
    'signature', p_sig, 'event_index', p_idx, 'slot', p_slot, 'block_time', 1765000000 + p_slot,
    'program', p_prog, 'name', p_name, 'data', p_data, 'account_keys', to_jsonb(p_keys)) || p_extra);
$$;

-- Order 1: A buys from B. Order 2: C buys from D. Both funded.
select pg_temp.ev('sigA1', 0, 100, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"initialized","to":"initialized","actor":"WaA1ice111111111111111111111111111111111111","slot":"100"}', array['WaA1ice111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111'],
  '{"escrow_pda":"EscrowPda1111111111111111111111111111111111","account":{"expected_assistant":"WaBob11111111111111111111111111111111111111","listing_id":"1111111111111111111111111111111111111111111111111111111111111111","amount":"20000000","usdc_mint":"UsdcMint11111111111111111111111111111111111","order_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","terms_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}');
select pg_temp.ev('sigA2', 0, 101, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"initialized","to":"funded","actor":"WaA1ice111111111111111111111111111111111111","slot":"101"}', array['WaA1ice111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']);
select pg_temp.ev('sigA2', 1, 101, 'escrow', 'EscrowFunded', '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","amount":"20000000"}', array['WaA1ice111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']);
select pg_temp.ev('sigC1', 0, 102, 'escrow', 'EscrowEvent',
  '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","from":"initialized","to":"initialized","actor":"WaCaro1111111111111111111111111111111111111","slot":"102"}', array['WaCaro1111111111111111111111111111111111111', 'EscrowPda2111111111111111111111111111111111'],
  '{"escrow_pda":"EscrowPda2111111111111111111111111111111111","account":{"expected_assistant":"WaDave1111111111111111111111111111111111111","listing_id":"2222222222222222222222222222222222222222222222222222222222222222","amount":"30000000","usdc_mint":"UsdcMint11111111111111111111111111111111111","order_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","terms_hash":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}');
select pg_temp.ev('sigC2', 0, 103, 'escrow', 'EscrowEvent',
  '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","from":"initialized","to":"funded","actor":"WaCaro1111111111111111111111111111111111111","slot":"103"}', array['WaCaro1111111111111111111111111111111111111', 'EscrowPda2111111111111111111111111111111111']);

select set_config('test.o1', (select id::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), true);
select set_config('test.o2', (select id::text from public.orders where escrow_pda = 'EscrowPda2111111111111111111111111111111111'), true);


select is((select state::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'funded', 'init + fund projects to funded');
select is((select amount_usdc_base from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 20000000::bigint, 'amount from EscrowFunded');
select is((select customer_profile_id from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), '00000000-0000-4000-8000-00000000000a'::uuid, 'customer resolved from linked wallet');
select is((select count(*) from public.notification_outbox where kind = 'order.funded' and profile_id = '00000000-0000-4000-8000-00000000000b'), 1::bigint, 'assistant notified of funding');

-- Replaying the same events is a no-op.
select is(pg_temp.ev('sigA2', 0, 101, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"initialized","to":"funded","actor":"WaA1ice111111111111111111111111111111111111","slot":"101"}', array['WaA1ice111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']), 'duplicate', 'replayed event reports duplicate');
select is(pg_temp.ev('sigA1', 0, 100, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"initialized","to":"initialized","actor":"WaA1ice111111111111111111111111111111111111","slot":"100"}', array['WaA1ice111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111'],
  '{"escrow_pda":"EscrowPda1111111111111111111111111111111111","account":{"expected_assistant":"WaBob11111111111111111111111111111111111111","amount":"1"}}'), 'duplicate', 'replayed init reports duplicate');
select is((select count(*) from public.orders where escrow_pda in ('EscrowPda1111111111111111111111111111111111', 'EscrowPda2111111111111111111111111111111111')), 2::bigint, 'no extra order rows after replay');
select is((select amount_usdc_base from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 20000000::bigint, 'replay does not overwrite fields');
select is((select count(*) from public.notification_outbox n join public.orders o on o.id = n.order_uuid where n.kind = 'order.funded' and o.escrow_pda in ('EscrowPda1111111111111111111111111111111111', 'EscrowPda2111111111111111111111111111111111')), 2::bigint, 'no duplicate notifications after replay');

-- Confirmed hint: UI only.
select ok(public.set_state_hint('{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","account_keys":["EscrowPda1111111111111111111111111111111111"],"state":"in_progress","slot":105,"signature":"sigA3"}'::jsonb), 'confirmed hint stored');
select is((select state::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'funded', 'hint does not change state');
select is((select state_hint::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'in_progress', 'hint visible');

-- Out of order: delivery (slot 106) ingested before acceptance (slot 105).
select pg_temp.ev('sigA4', 0, 106, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"in_progress","to":"awaiting_acceptance","actor":"WaBob11111111111111111111111111111111111111","slot":"106"}', array['WaBob11111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']);
select pg_temp.ev('sigA4', 1, 106, 'escrow', 'EscrowDelivered',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","delivered_at":1765000106,"finalize_eligible_at":1765259306,"deliverable_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}', array['WaBob11111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']);
select is((select state::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'funded', 'early transition waits for the missing one');
select pg_temp.ev('sigA3', 0, 105, 'escrow', 'EscrowEvent',
  '{"order_id":"7777777777777777777777777777777777777777777777777777777777777777","from":"funded","to":"in_progress","actor":"WaBob11111111111111111111111111111111111111","slot":"105"}', array['WaBob11111111111111111111111111111111111111', 'EscrowPda1111111111111111111111111111111111']);
select is((select state::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'awaiting_acceptance', 'pending transition applied once the gap fills');
select is((select assistant_profile_id from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), '00000000-0000-4000-8000-00000000000b'::uuid, 'assistant set on accept');
select is((select deliverable_hash::text from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'deliverable hash mirrored');
select is((select state_hint from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), null::public.escrow_state, 'finalized state clears the hint');
select is((select count(*) from public.chain_events where escrow_pda = 'EscrowPda1111111111111111111111111111111111' and not applied), 0::bigint, 'nothing left pending');

-- Dispute path on order 2: accept, dispute, case opened, ruled, resolved.
select pg_temp.ev('sigC3', 0, 110, 'escrow', 'EscrowEvent', '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","from":"funded","to":"in_progress","actor":"WaDave1111111111111111111111111111111111111","slot":"110"}', array['EscrowPda2111111111111111111111111111111111']);
select pg_temp.ev('sigC4', 0, 111, 'escrow', 'EscrowEvent', '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","from":"in_progress","to":"disputed","actor":"WaCaro1111111111111111111111111111111111111","slot":"111"}', array['EscrowPda2111111111111111111111111111111111']);
select pg_temp.ev('sigC5', 0, 112, 'dispute', 'CaseOpened',
  '{"escrow":"EscrowPda2111111111111111111111111111111111","opener":"WaCaro1111111111111111111111111111111111111","bond_amount":"10000000","evidence_deadline":1765172912,"ruling_deadline":1766209711,"collateral_locked":false}', array['EscrowPda2111111111111111111111111111111111']);
select is((select status::text from public.disputes where escrow_pda = 'EscrowPda2111111111111111111111111111111111'), 'opened', 'case mirrored');
select is((select count(*) from public.notification_outbox n join public.orders o on o.id = n.order_uuid where n.kind = 'dispute.opened' and o.escrow_pda = 'EscrowPda2111111111111111111111111111111111'), 2::bigint, 'both parties notified of the case');
select pg_temp.ev('sigC6', 0, 113, 'dispute', 'EvidenceSubmitted', '{"escrow":"EscrowPda2111111111111111111111111111111111","party":0,"evidence_hash":"ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff"}', array['EscrowPda2111111111111111111111111111111111']);
select pg_temp.ev('sigC7', 0, 114, 'dispute', 'CaseRuled',
  '{"escrow":"EscrowPda2111111111111111111111111111111111","mediator":"UsdcMint11111111111111111111111111111111111","refund_customer":true,"winner":"WaCaro1111111111111111111111111111111111111","bond_amount":"10000000"}', array['EscrowPda2111111111111111111111111111111111']);
select pg_temp.ev('sigC7', 1, 114, 'escrow', 'EscrowEvent', '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","from":"disputed","to":"refunded","actor":"UsdcMint11111111111111111111111111111111111","slot":"114"}', array['EscrowPda2111111111111111111111111111111111']);
select pg_temp.ev('sigC7', 2, 114, 'escrow', 'EscrowResolved', '{"order_id":"8888888888888888888888888888888888888888888888888888888888888888","refund_customer":true,"amount":"30000000"}', array['EscrowPda2111111111111111111111111111111111']);
select is((select customer_evidence_hash::text from public.disputes where escrow_pda = 'EscrowPda2111111111111111111111111111111111'), 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'customer evidence hash mirrored');
select is((select status::text || '/' || refund_customer::text from public.disputes where escrow_pda = 'EscrowPda2111111111111111111111111111111111'), 'ruled/true', 'ruling mirrored');
select is((select state::text || '/' || refund_customer::text from public.orders where escrow_pda = 'EscrowPda2111111111111111111111111111111111'), 'refunded/true', 'escrow refunded by resolver');

-- Event seen before its order's init (missed init) is resolved when the init arrives.
select pg_temp.ev('sigE2', 0, 121, 'escrow', 'EscrowEvent', '{"order_id":"9999999999999999999999999999999999999999999999999999999999999999","from":"initialized","to":"funded","actor":"WaA1ice111111111111111111111111111111111111","slot":"121"}', array['EscrowPda3111111111111111111111111111111111']);
select pg_temp.ev('sigE1', 0, 120, 'escrow', 'EscrowEvent',
  '{"order_id":"9999999999999999999999999999999999999999999999999999999999999999","from":"initialized","to":"initialized","actor":"WaA1ice111111111111111111111111111111111111","slot":"120"}', array['EscrowPda3111111111111111111111111111111111'],
  '{"escrow_pda":"EscrowPda3111111111111111111111111111111111","account":{"expected_assistant":"WaBob11111111111111111111111111111111111111","amount":"5000000"}}');
select is((select state::text from public.orders where escrow_pda = 'EscrowPda3111111111111111111111111111111111'), 'funded', 'orphan event applied after late init');

-- Chat rate limit: 30 per minute per sender.
select lives_ok($$insert into public.order_messages (order_uuid, sender_profile_id, body)
  select current_setting('test.o1')::uuid, '00000000-0000-4000-8000-00000000000a', 'm' || g from generate_series(1, 30) g$$, '30 messages allowed');
select throws_like($$insert into public.order_messages (order_uuid, sender_profile_id, body) values (current_setting('test.o1')::uuid, '00000000-0000-4000-8000-00000000000a', 'one too many')$$,
  '%rate limit%', '31st message in a minute is refused');

-- Deletion request: profile anonymised, chat removed, order mirror kept without the profile link.
insert into public.deletion_requests (profile_id) values ('00000000-0000-4000-8000-00000000000c');
select public.process_deletion_request((select id from public.deletion_requests where profile_id = '00000000-0000-4000-8000-00000000000c'));
select is((select coalesce(display_name, '<null>') || '/' || (deleted_at is not null)::text from public.profiles where id = '00000000-0000-4000-8000-00000000000c'),
  '<null>/true', 'deleted profile anonymised');

select * from finish();
rollback;
