-- mediator_rulings: only mediators write/read; reason required; signature set once. Fake data only.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

insert into public.profiles (id, display_name, is_assistant) values
  ('00000000-0000-4000-8000-0000000001aa', 'Cust (fake)', false),
  ('00000000-0000-4000-8000-0000000001ee', 'Med (fake mediator)', false);
insert into public.staff_roles (profile_id, role, granted_by) values ('00000000-0000-4000-8000-0000000001ee', 'mediator', 'test');

-- Non-mediator cannot write or read
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000001aa","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.mediator_rulings (escrow_pda, mediator_profile_id, mediator_wallet, refund_customer, amount_usdc_base, recipient_wallet, reason, route)
  values ('EscrowPda3111111111111111111111111111111111', '00000000-0000-4000-8000-0000000001aa', 'WaMed11111111111111111111111111111111111111', true, 1, 'WaCust1111111111111111111111111111111111111', 'a reason that is long enough to pass', 'direct')$$,
  '%row-level security%', 'non-mediator cannot record a ruling');
select is((select count(*) from public.mediator_rulings), 0::bigint, 'non-mediator reads nothing');
reset role;

-- Mediator
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000001ee","role":"authenticated"}', true);
set local role authenticated;
select throws_like($$insert into public.mediator_rulings (escrow_pda, mediator_wallet, refund_customer, amount_usdc_base, recipient_wallet, reason, route)
  values ('EscrowPda3111111111111111111111111111111111', 'WaMed11111111111111111111111111111111111111', true, 1, 'WaCust1111111111111111111111111111111111111', 'too short', 'direct')$$,
  '%check constraint%', 'reason must be at least 20 characters');
select lives_ok($$insert into public.mediator_rulings (escrow_pda, mediator_wallet, refund_customer, amount_usdc_base, recipient_wallet, reason, route)
  values ('EscrowPda3111111111111111111111111111111111', 'WaMed11111111111111111111111111111111111111', true, 20000000, 'WaCust1111111111111111111111111111111111111', 'Delivery photo does not match the order; refund.', 'direct')$$,
  'mediator records a ruling with a reason');
select throws_like($$update public.mediator_rulings set reason = 'rewritten reason that is long enough' $$,
  '%permission denied%', 'reason cannot be edited before signing');
select throws_like($$update public.mediator_rulings set amount_usdc_base = 1$$, '%permission denied%', 'amount cannot be edited');
update public.mediator_rulings set signature = 'sig-first' where escrow_pda = 'EscrowPda3111111111111111111111111111111111';
select is((select signature from public.mediator_rulings), 'sig-first', 'signature set once');
update public.mediator_rulings set signature = 'sig-second' where escrow_pda = 'EscrowPda3111111111111111111111111111111111';
select is((select signature from public.mediator_rulings), 'sig-first', 'signature cannot be overwritten');
reset role;

select * from finish();
rollback;
