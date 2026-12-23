-- RLS: parties only, evidence private, mirrors read-only, ledgers service-only. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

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


insert into public.order_messages (order_uuid, sender_profile_id, body)
values (current_setting('test.o1')::uuid, '00000000-0000-4000-8000-00000000000a', 'gate code is fake-1234');
insert into public.order_details (order_id, customer_profile_id, order_hash, details)
values ('7777777777777777777777777777777777777777777777777777777777777777', '00000000-0000-4000-8000-00000000000a', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '{"note":"fake drop-off note"}');
insert into public.evidence_objects (order_uuid, uploader_profile_id, kind, storage_path, sha256, size_bytes, mime_type)
values (current_setting('test.o1')::uuid, '00000000-0000-4000-8000-00000000000b', 'deliverable',
        current_setting('test.o1') || '/00000000-0000-4000-8000-00000000000b/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 1000, 'image/jpeg');
insert into storage.objects (bucket_id, name)
values ('evidence', current_setting('test.o1') || '/00000000-0000-4000-8000-00000000000b/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff');
insert into public.push_tokens (token, profile_id, platform) values ('ExponentPushToken[fakeB]', '00000000-0000-4000-8000-00000000000b', 'android');
insert into public.assistant_availability (profile_id, geohash5, updated_at, expires_at)
values ('00000000-0000-4000-8000-00000000000d', '9qqj7', now() - interval '30 minutes', now() - interval '20 minutes');

-- Customer A
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders), 1::bigint, 'A sees exactly one order');
select is((select escrow_pda::text from public.orders), 'EscrowPda1111111111111111111111111111111111', 'A sees only own order');
select is((select count(*) from public.order_messages), 1::bigint, 'A sees own order chat');
select is((select count(*) from public.order_details), 1::bigint, 'A sees own order details');
select is((select count(*) from public.evidence_objects), 1::bigint, 'A sees evidence on own order');
select is((select count(*) from storage.objects where bucket_id = 'evidence'), 1::bigint, 'A can read evidence file of own order');
select is((select count(*) from public.wallets), 1::bigint, 'A sees only own wallet link');
select is((select count(*) from public.push_tokens), 0::bigint, 'A cannot see B push tokens');
select is((select count(*) from public.assistant_availability where profile_id = '00000000-0000-4000-8000-00000000000d'), 0::bigint, 'expired availability is hidden');
select throws_like($$insert into public.order_messages (order_uuid, sender_profile_id, body) values (current_setting('test.o1')::uuid, '00000000-0000-4000-8000-00000000000b', 'spoof')$$,
  '%row-level security%', 'A cannot send a message as B');
select throws_like($$insert into public.orders (escrow_pda, order_id, customer_wallet, state, last_slot, last_signature) values ('EscrowPda3111111111111111111111111111111111', '9999999999999999999999999999999999999999999999999999999999999999', 'WaA1ice111111111111111111111111111111111111', 'completed', 1, 'x')$$,
  '%permission denied%', 'clients cannot write the orders mirror');
select throws_like($$update public.orders set state = 'completed'$$, '%permission denied%', 'clients cannot change escrow state');
select throws_like($$select * from public.chain_events$$, '%permission denied%', 'chain_events is service-only');
select throws_like($$select * from public.audit_log$$, '%permission denied%', 'audit_log is service-only');
select throws_like($$select public.ingest_chain_event('{}'::jsonb)$$, '%permission denied%', 'clients cannot call the indexer entry point');
select throws_like($$insert into public.assistant_availability (profile_id, geohash5) values ('00000000-0000-4000-8000-00000000000a', '9qqj7')$$,
  '%row-level security%', 'non-assistant cannot publish availability');
update public.profiles set display_name = 'hacked' where id = '00000000-0000-4000-8000-00000000000b';
reset role;
select is((select display_name from public.profiles where id = '00000000-0000-4000-8000-00000000000b'), 'Bob (fake)', 'A cannot edit B profile');

-- Customer C (stranger to order 1)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 0::bigint, 'C cannot see A order');
select is((select count(*) from public.order_messages), 0::bigint, 'C cannot read A chat');
select is((select count(*) from public.order_details), 0::bigint, 'C cannot read A order details');
select is((select count(*) from public.evidence_objects), 0::bigint, 'C cannot see evidence rows of A order');
select is((select count(*) from storage.objects where bucket_id = 'evidence'), 0::bigint, 'C cannot read evidence files of A order');
select throws_like($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o1')::uuid, 'hi')$$,
  '%row-level security%', 'C cannot post into A chat');
select throws_like($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o1') || '/00000000-0000-4000-8000-00000000000c/ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff')$$,
  '%row-level security%', 'C cannot upload evidence into A order');
reset role;

-- Assistant B (expected assistant of order 1)
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders), 1::bigint, 'B sees only the order on their listing');
select is((select count(*) from public.order_details), 1::bigint, 'B reads details of the order on their listing');
reset role;

-- Assistant D
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-00000000000d","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders where escrow_pda = 'EscrowPda1111111111111111111111111111111111'), 0::bigint, 'D cannot see another assistant order');
reset role;

-- Mediator
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000000ee","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from storage.objects where bucket_id = 'evidence'), 1::bigint, 'mediator can read evidence files');
reset role;

-- anon
select set_config('request.jwt.claims', '{}', true);
set local role anon;
select throws_like($$select * from public.listings$$, '%permission denied%', 'anon reads nothing');
reset role;

select * from finish();
rollback;
