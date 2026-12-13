-- Local development seed. FAKE DATA ONLY: no real people, wallets or locations.
insert into public.profiles (id, display_name, is_assistant) values
  ('10000000-0000-4000-8000-000000000001', 'Demo Customer', false),
  ('10000000-0000-4000-8000-000000000002', 'Demo Assistant', true),
  ('10000000-0000-4000-8000-000000000003', 'Demo Mediator', false)
on conflict do nothing;
insert into public.staff_roles (profile_id, role, granted_by)
values ('10000000-0000-4000-8000-000000000003', 'mediator', 'seed') on conflict do nothing;
insert into public.wallets (address, profile_id) values
  ('DemoCustomer111111111111111111111111111111', '10000000-0000-4000-8000-000000000001'),
  ('DemoAssistant11111111111111111111111111111', '10000000-0000-4000-8000-000000000002')
on conflict do nothing;
insert into public.assistant_availability (profile_id, geohash5)
values ('10000000-0000-4000-8000-000000000002', '9qqj7') on conflict do nothing;

-- A listing and an order driven through the indexer entry point, as the indexer would.
select public.ingest_chain_event(jsonb_build_object(
  'signature', 'seedSig1', 'event_index', 0, 'slot', 1000, 'block_time', 1765600000,
  'program', 'marketplace', 'name', 'ListingEvent',
  'data', jsonb_build_object('listing_id', repeat('1', 64), 'from', 'open', 'to', 'open', 'actor', 'DemoAssistant11111111111111111111111111111', 'slot', '1000'),
  'account_keys', jsonb_build_array('DemoAssistant11111111111111111111111111111', 'DemoListingPda111111111111111111111111111'),
  'listing_pda', 'DemoListingPda111111111111111111111111111',
  'account', jsonb_build_object('title', 'Grocery pickup (demo)', 'price_usdc_base', '25000000', 'terms_hash', repeat('c', 64), 'expires_at', 1766000000)));

select public.ingest_chain_event(jsonb_build_object(
  'signature', 'seedSig2', 'event_index', 0, 'slot', 1001, 'block_time', 1765600100,
  'program', 'escrow', 'name', 'EscrowEvent',
  'data', jsonb_build_object('order_id', repeat('a', 64), 'from', 'initialized', 'to', 'initialized', 'actor', 'DemoCustomer111111111111111111111111111111', 'slot', '1001'),
  'account_keys', jsonb_build_array('DemoCustomer111111111111111111111111111111', 'DemoEscrowPda1111111111111111111111111111'),
  'escrow_pda', 'DemoEscrowPda1111111111111111111111111111',
  'account', jsonb_build_object('expected_assistant', 'DemoAssistant11111111111111111111111111111', 'listing_id', repeat('1', 64),
    'amount', '25000000', 'order_hash', repeat('b', 64), 'terms_hash', repeat('c', 64))));

select public.ingest_chain_event(jsonb_build_object(
  'signature', 'seedSig3', 'event_index', 0, 'slot', 1002, 'block_time', 1765600200,
  'program', 'escrow', 'name', 'EscrowEvent',
  'data', jsonb_build_object('order_id', repeat('a', 64), 'from', 'initialized', 'to', 'funded', 'actor', 'DemoCustomer111111111111111111111111111111', 'slot', '1002'),
  'account_keys', jsonb_build_array('DemoCustomer111111111111111111111111111111', 'DemoEscrowPda1111111111111111111111111111')));

insert into public.order_details (order_id, customer_profile_id, order_hash, details)
values (repeat('a', 64), '10000000-0000-4000-8000-000000000001', repeat('b', 64), '{"items":["demo item"],"note":"demo note"}')
on conflict do nothing;
