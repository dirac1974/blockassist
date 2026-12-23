-- Regression tests for the security defects S1-S3 and S5-S9 (migrations 20261223000200-000900). Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(49);

-- Fixtures. A customer, B approved assistant (lister), C stranger, D second approved assistant, M mediator, X unapproved.
insert into public.profiles (id, display_name, is_assistant) values
  ('00000000-0000-4000-8000-0000000004aa', 'Ann (fake)', false), ('00000000-0000-4000-8000-0000000004bb', 'Ben (fake)', true), ('00000000-0000-4000-8000-0000000004cc', 'Cy (fake)', false),
  ('00000000-0000-4000-8000-0000000004dd', 'Dee (fake)', true), ('00000000-0000-4000-8000-0000000004ee', 'Mo (fake)', false), ('00000000-0000-4000-8000-0000000004ff', 'Xi (fake)', false);
insert into public.staff_roles (profile_id, role, granted_by) values ('00000000-0000-4000-8000-0000000004ee', 'mediator', 'test');
insert into public.wallets (address, profile_id) values ('WaA4ice111111111111111111111111111111111111', '00000000-0000-4000-8000-0000000004aa'), ('WaBob41111111111111111111111111111111111111', '00000000-0000-4000-8000-0000000004bb');
insert into public.orders (escrow_pda, order_id, customer_wallet, customer_profile_id, expected_assistant_wallet, expected_assistant_profile_id, state, last_slot, last_signature)
values ('EscrowPda4111111111111111111111111111111111', '4444444444444444444444444444444444444444444444444444444444444444', 'WaA4ice111111111111111111111111111111111111', '00000000-0000-4000-8000-0000000004aa', 'WaBob41111111111111111111111111111111111111', '00000000-0000-4000-8000-0000000004bb', 'funded', 1, 'fix1');
select set_config('test.o', (select id::text from public.orders where escrow_pda = 'EscrowPda4111111111111111111111111111111111'), true);
insert into public.order_details (order_id, customer_profile_id, order_hash, details)
values ('4444444444444444444444444444444444444444444444444444444444444444', '00000000-0000-4000-8000-0000000004aa', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', '{"notes":"fake home address"}');

-- S1: order notes only for the assistant who accepted, only while the order is active.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.order_details), 0::bigint, 'S1: lister cannot read notes before accepting');
reset role;
update public.orders set state = 'cancelled' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.order_details), 0::bigint, 'S1: lister cannot read notes after a cancellation');
reset role;
update public.orders set state = 'in_progress', assistant_wallet = 'WaBob41111111111111111111111111111111111111', assistant_profile_id = '00000000-0000-4000-8000-0000000004bb' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.order_details), 1::bigint, 'S1: assistant reads notes once accepted');
reset role;
update public.orders set state = 'completed', resolved_at = now() where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.order_details), 0::bigint, 'S1: assistant loses the notes when the order ends');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.order_details), 1::bigint, 'S1: customer always reads own notes');
reset role;

-- S2: approval is server-only; official-looking names are reserved.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004ff","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$update public.profiles set is_assistant = true where id = '00000000-0000-4000-8000-0000000004ff'$$, '%permission denied%', 'S2: cannot approve oneself');
select throws_like($$insert into public.profiles (id, is_assistant) values ('00000000-0000-4000-8000-0000000004ff', true)$$, '%permission denied%', 'S2: cannot sign up approved');
select throws_like($$update public.profiles set display_name = 'BlockAssist Support' where id = '00000000-0000-4000-8000-0000000004ff'$$, '%reserved%', 'S2: cannot take a support name');
select lives_ok($$update public.profiles set display_name = 'Badminton Bob' where id = '00000000-0000-4000-8000-0000000004ff'$$, 'S2: ordinary names still work');
reset role;
select is((select array_agg(n) from unnest(array[E'support', E'S U P P O R T', E'Block Assist', E'block-assist help', E'ADMIN', E'Admin 2', E'ad min', E'Mia Admin', E'M0derator', E'Helpdesk', E'BIockAssist', E'Supp\u043ert', E'S\u00fcpport', E'Suppor\u200bt', E'Official Dispatch', E'Safety Team', E'\uff33upport']) n where not public.is_reserved_name(n)), null::text[], 'S2: every spelling of a reserved name is caught');
select is((select array_agg(n) from unnest(array[E'Badminton Bob', E'Maria', E'Vlad Min', E'Modesto Ruiz', E'Stafford', E'Rooth', E'Jo\u00e3o', E'Sandy Staffan', E'\u6797']) n where public.is_reserved_name(n)), null::text[], 'S2: ordinary names are not');
select lives_ok($$update public.profiles set display_name = 'BlockAssist Support' where id = '00000000-0000-4000-8000-0000000004ee'$$, 'S2: the service can name real staff');

-- S3: a case indexed before its order is linked, visible and notified once the order arrives.
create function pg_temp.ev(p_sig text, p_slot bigint, p_prog text, p_name text, p_data jsonb, p_extra jsonb default '{}')
returns text language sql as $$
  select public.ingest_chain_event(jsonb_build_object('signature', p_sig, 'event_index', 0, 'slot', p_slot, 'block_time', 1765000000 + p_slot,
    'program', p_prog, 'name', p_name, 'data', p_data) || p_extra);
$$;
select pg_temp.ev('s3case', 20, 'dispute', 'CaseOpened', '{"case":"CasePda611111111111111111111111111111111111","escrow":"EscrowPda6111111111111111111111111111111111","opener":"WaA4ice111111111111111111111111111111111111","bond_amount":"10000000","evidence_deadline":1765172912,"ruling_deadline":1766209711,"collateral_locked":false}');
select pg_temp.ev('s3init', 10, 'escrow', 'EscrowEvent', '{"escrow":"EscrowPda6111111111111111111111111111111111","order_id":"6666666666666666666666666666666666666666666666666666666666666666","from":"initialized","to":"initialized","actor":"WaA4ice111111111111111111111111111111111111","slot":"10"}', '{"account":{"expected_assistant":"WaBob41111111111111111111111111111111111111","amount":"5000000"}}');
select is((select d.order_uuid from public.disputes d where d.escrow_pda = 'EscrowPda6111111111111111111111111111111111'), (select id from public.orders where escrow_pda = 'EscrowPda6111111111111111111111111111111111'), 'S3: late order is linked to its case');
select is((select count(*) from public.notification_outbox n join public.orders o on o.id = n.order_uuid where o.escrow_pda = 'EscrowPda6111111111111111111111111111111111' and n.kind = 'dispute.opened'), 2::bigint, 'S3: both parties are notified, once');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.disputes where escrow_pda = 'EscrowPda6111111111111111111111111111111111'), 1::bigint, 'S3: customer sees the case');
reset role;
insert into public.deletion_requests (profile_id) values ('00000000-0000-4000-8000-0000000004aa');
select public.process_pending_deletions();
select is((select status::text || '/' || note from public.deletion_requests where profile_id = '00000000-0000-4000-8000-0000000004aa'), 'pending/deferred: open dispute', 'S3: deletion waits for the case');
update public.disputes set status = 'expired' where escrow_pda = 'EscrowPda6111111111111111111111111111111111';

-- S5: availability is visible to its owner and the server only.
insert into public.assistant_availability (profile_id, geohash5) values ('00000000-0000-4000-8000-0000000004bb', '9qqj7'), ('00000000-0000-4000-8000-0000000004dd', '9qqj7'), ('00000000-0000-4000-8000-0000000004ff', '9qqj7');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004cc","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.assistant_availability), 0::bigint, 'S5: users cannot poll assistants');
select throws_like($$select * from public.match_assistants(array['9qqj7'])$$, '%permission denied%', 'S5: matching is server-only');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select array_agg(profile_id) from public.assistant_availability), array['00000000-0000-4000-8000-0000000004bb'::uuid], 'S5: assistant sees own row');
reset role;
select is((select count(*) from public.match_assistants(array['9qqj7']) m where m in ('00000000-0000-4000-8000-0000000004bb', '00000000-0000-4000-8000-0000000004dd', '00000000-0000-4000-8000-0000000004ff')), 2::bigint, 'S5: server matches approved assistants only');

-- S6: chat closes 24 h after the order ends; blocks are honoured both ways.
update public.orders set state = 'completed', resolved_at = now() - interval '23 hours' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, 'S6: chat still open 23 h after completion');
reset role;
update public.orders set state = 'completed', resolved_at = now() - interval '25 hours' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, '%row-level security%', 'S6: chat closed 25 h after completion');
reset role;
update public.orders set state = 'refunded' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, '%row-level security%', 'S6: chat closed 25 h after a refund');
reset role;
update public.orders set state = 'in_progress', resolved_at = null where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, 'S6: chat open while the order is active');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.user_blocks (blocked_profile_id) values ('00000000-0000-4000-8000-0000000004bb')$$, 'S6: customer blocks the assistant');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, '%row-level security%', 'S6: blocked assistant cannot write');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, '%row-level security%', 'S6: nor can the blocker');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.user_blocks), 0::bigint, 'S6: the blocked person cannot see the block');
select throws_like($$insert into public.user_blocks (blocker_profile_id, blocked_profile_id) values ('00000000-0000-4000-8000-0000000004aa', '00000000-0000-4000-8000-0000000004cc')$$, '%row-level security%', 'S6: cannot block on behalf of others');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
delete from public.user_blocks;
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into public.order_messages (order_uuid, body) values (current_setting('test.o')::uuid, 'hi')$$, 'S6: unblocking reopens the chat');
reset role;

-- S7: uploads need an active order, the exact path and at most 30 files per uploader and order.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004bb/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$$, 'S7: assistant uploads while the order is active');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004bb/readme.exe')$$, '%row-level security%', 'S7: the file name must be a sha256');
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004aa/eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee')$$, '%row-level security%', 'S7: cannot upload into another folder');
reset role;
update public.orders set state = 'completed', resolved_at = now() where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004bb/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd')$$, '%row-level security%', 'S7: no uploads after completion');
reset role;
update public.orders set state = 'in_progress', resolved_at = null where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
insert into storage.objects (bucket_id, name)
select 'evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004bb/' || lpad(to_hex(g), 64, '0') from generate_series(1, 29) g;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004bb","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into storage.objects (bucket_id, name) values ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004bb/dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd')$$, '%row-level security%', 'S7: the 31st file is refused');
reset role;
select is((select count(*) from public.orphan_evidence(1000) f where f like current_setting('test.o') || '%'), 0::bigint, 'S7: fresh uploads are not swept');
insert into storage.objects (bucket_id, name, created_at) values
  ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004aa/1111111111111111111111111111111111111111111111111111111111111111', now() - interval '2 days'), ('evidence', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004aa/2222222222222222222222222222222222222222222222222222222222222222', now() - interval '2 days');
insert into public.evidence_objects (order_uuid, uploader_profile_id, kind, storage_path, sha256, size_bytes, mime_type)
values (current_setting('test.o')::uuid, '00000000-0000-4000-8000-0000000004aa', 'dispute', current_setting('test.o') || '/00000000-0000-4000-8000-0000000004aa/2222222222222222222222222222222222222222222222222222222222222222', '2222222222222222222222222222222222222222222222222222222222222222', 10, 'image/png');
select is((select array_agg(f) from public.orphan_evidence(1000) f where f like current_setting('test.o') || '%'), array[current_setting('test.o') || '/00000000-0000-4000-8000-0000000004aa/1111111111111111111111111111111111111111111111111111111111111111'], 'S7: an old file without a row is swept, a recorded one is not');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$select * from public.orphan_evidence()$$, '%permission denied%', 'S7: clients cannot list files');
reset role;

-- S8: a mediator reads an order only while its case is open.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004ee","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders) || '/' || (select count(*) from public.order_details) || '/' || (select count(*) from public.order_messages where body = 'hi') || '/' || (select count(*) from public.evidence_objects) || '/' || (select count(*) from storage.objects where name like '%/2222222222222222222222222222222222222222222222222222222222222222'), '0/0/0/0/0', 'S8: nothing from an undisputed order');
reset role;
update public.orders set state = 'disputed' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
insert into public.disputes (escrow_pda, order_uuid, opener_wallet, bond_amount_usdc_base, status, last_slot, last_signature)
values ('EscrowPda4111111111111111111111111111111111', current_setting('test.o')::uuid, 'WaA4ice111111111111111111111111111111111111', 10000000, 'opened', 30, 'fix2');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004ee","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders) || '/' || (select count(*) from public.order_details) || '/' || (select count(*) from public.order_messages where body = 'hi') || '/' || (select count(*) from public.evidence_objects) || '/' || (select count(*) from storage.objects where name like '%/2222222222222222222222222222222222222222222222222222222222222222'), '1/1/3/1/1', 'S8: the disputed order with its notes, chat and evidence');
reset role;
update public.disputes set status = 'ruled' where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004ee","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.orders) || '/' || (select count(*) from public.order_details) || '/' || (select count(*) from public.order_messages where body = 'hi') || '/' || (select count(*) from public.evidence_objects) || '/' || (select count(*) from storage.objects where name like '%/2222222222222222222222222222222222222222222222222222222222222222'), '0/0/0/0/0', 'S8: access ends with the case');
reset role;

-- S9: pending deletions run as a batch; files without a row are reported and swept.
select public.process_pending_deletions();
select is((select status::text from public.deletion_requests where profile_id = '00000000-0000-4000-8000-0000000004aa'), 'pending', 'S9: still deferred while the escrow is disputed');
update public.orders set state = 'refunded', resolved_at = now() where escrow_pda = 'EscrowPda4111111111111111111111111111111111';
insert into public.listing_details (listing_pda, lister_profile_id, terms_hash, details) values ('Listing411111111111111111111111111111111111', '00000000-0000-4000-8000-0000000004bb', 'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc', '{}');
insert into public.deletion_requests (profile_id) values ('00000000-0000-4000-8000-0000000004bb');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000004aa","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$select public.process_pending_deletions()$$, '%permission denied%', 'S9: clients cannot run the job');
reset role;
select is((public.process_pending_deletions() ->> 'failed')::int, 0, 'S9: batch runs without failures');
select is((select count(*) from public.deletion_requests where profile_id in ('00000000-0000-4000-8000-0000000004aa', '00000000-0000-4000-8000-0000000004bb') and status = 'done'), 2::bigint, 'S9: both requests are done');
select is((select count(*) from public.profiles where id in ('00000000-0000-4000-8000-0000000004aa', '00000000-0000-4000-8000-0000000004bb') and deleted_at is not null and display_name is null), 2::bigint, 'S9: both profiles are anonymised');
select is((select count(*) from public.listing_details where lister_profile_id = '00000000-0000-4000-8000-0000000004bb'), 0::bigint, 'S9: listing descriptions are deleted');
select is((select count(*) from public.orphan_evidence(1000) f where f like current_setting('test.o') || '%'), 32::bigint, 'S9: all their files are now swept, recorded or not');
select ok(public.invoke_retention() is null, 'S9: the http job does nothing until its secrets exist');

select * from finish();
rollback;
