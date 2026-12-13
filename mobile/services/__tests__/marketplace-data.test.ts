import { DEVNET_USDC_MINT, EscrowStatus, ListingStatus, clusterConfig } from '@blockassist/sdk';
import { PublicKey, type Connection } from '@solana/web3.js';
import { describe, expect, it, vi } from 'vitest';
import { base58Encode, bytesToHex } from '../../lib/base58';
import { canonicalJson, sha256Hex } from '../../lib/hash';
import { accountInfo, disc, escrowData, fill, listingData, newKey } from '../../test-support/chain-fixtures';
import { fakeDb } from '../../test-support/fake-db';
import { ESCROW_CUSTOMER_OFFSET, ESCROW_EXPECTED_ASSISTANT_OFFSET, accountDiscriminator, orderFromAccount } from '../chain-reads';
import {
  fetchListingDescription,
  fetchMyOrders,
  fetchOpenListings,
  fetchOrder,
  hasOpenCase,
  listingFromRow,
  orderFromRow,
  saveListingDetails,
  saveOrderDetails,
  subscribeOrder,
  type DataDeps,
} from '../marketplace-data';

const ids = clusterConfig('devnet').programIds;
const NOW = Date.parse('2026-12-13T12:00:00Z');

const orderRow = (over: Record<string, unknown> = {}) => ({
  id: '11111111-2222-4333-8444-555555555555',
  escrow_pda: 'ESCROW',
  order_id: 'aa'.repeat(32),
  listing_id: 'bb'.repeat(32),
  customer_wallet: 'CUST',
  assistant_wallet: null,
  expected_assistant_wallet: 'ASST',
  amount_usdc_base: '9007199254740993',
  state: 'funded',
  state_hint: null,
  state_hint_at: null,
  deliverable_hash: null,
  order_hash: 'cc'.repeat(32),
  created_at_chain: '2026-12-13T11:00:00Z',
  delivered_at: null,
  disputed_at: null,
  updated_at: '2026-12-13T11:30:00Z',
  ...over,
});

function deps(db: ReturnType<typeof fakeDb>['db'], useDb: boolean, connection: Partial<Connection> = {}): DataDeps {
  return { db, useDb, connection: connection as Connection, ids, now: () => NOW };
}

describe('row mapping keeps amounts exact', () => {
  it('orders: text amount -> bigint above 2^53, escrow_state -> OrderStatus', () => {
    const o = orderFromRow(orderRow(), NOW);
    expect(o.amountUsdcBase).toBe(9_007_199_254_740_993n);
    expect(o.status).toBe('funded');
    expect(o.orderUuid).toBe('11111111-2222-4333-8444-555555555555');
    expect(o.assistant).toBeNull();
    expect(() => orderFromRow(orderRow({ amount_usdc_base: 12.5 }), NOW)).toThrow();
    expect(() => orderFromRow(orderRow({ state: 'open' }), NOW)).toThrow();
  });
  it('listings', () => {
    const l = listingFromRow({ listing_pda: 'L', listing_id: 'ab', lister_wallet: 'W', title: 'T', price_usdc_base: '15000000', terms_hash: 'cd', state: 'open', created_at_chain: null, expires_at: '2026-12-20T00:00:00Z' });
    expect(l).toMatchObject({ pda: 'L', priceUsdcBase: 15_000_000n, status: 'open', source: 'supabase' });
  });
});

describe('reads: Supabase mirror first', () => {
  it('open listings query: state=open, not expired, amounts cast to text', async () => {
    const f = fakeDb(() => ({ data: [], error: null }));
    const gpa = vi.fn();
    expect(await fetchOpenListings(deps(f.db, true, { getProgramAccounts: gpa }))).toEqual([]);
    expect(gpa).not.toHaveBeenCalled();
    const ops = f.calls[0].ops;
    expect(f.calls[0].table).toBe('listings');
    expect(String(ops[0][1][0])).toContain('price_usdc_base::text');
    expect(ops).toContainEqual(['eq', ['state', 'open']]);
    expect(ops).toContainEqual(['gt', ['expires_at', new Date(NOW).toISOString()]]);
  });

  it('my orders: filters on all three wallet columns', async () => {
    const f = fakeDb(() => ({ data: [orderRow()], error: null }));
    const orders = await fetchMyOrders(deps(f.db, true), 'CUST');
    expect(orders).toHaveLength(1);
    expect(f.calls[0].ops).toContainEqual(['or', ['customer_wallet.eq.CUST,expected_assistant_wallet.eq.CUST,assistant_wallet.eq.CUST']]);
  });

  it('subscribes to realtime changes of this order and its dispute, and unsubscribes', () => {
    const f = fakeDb();
    const onChange = vi.fn();
    const stop = subscribeOrder({ db: f.db, useDb: true }, 'ESC', onChange);
    const ch = f.channels[0];
    expect(ch.subscribed).toBe(true);
    expect(ch.ons.map((o) => (o[1] as { table: string; filter: string }).table)).toEqual(['orders', 'disputes']);
    expect(ch.ons.every((o) => (o[1] as { filter: string }).filter === 'escrow_pda=eq.ESC')).toBe(true);
    (ch.ons[0][2] as () => void)();
    expect(onChange).toHaveBeenCalledTimes(1);
    stop();
    expect(f.removed).toHaveLength(1);
    expect(subscribeOrder({ db: f.db, useDb: false }, 'ESC', onChange)).toBeTypeOf('function');
    expect(f.channels).toHaveLength(1);
  });

  it('writes order and listing details only when the backend is in use', async () => {
    const f = fakeDb();
    await saveOrderDetails({ db: f.db, useDb: false }, { order_id: 'a', order_hash: 'b', details: {} });
    expect(f.calls).toHaveLength(0);
    await saveOrderDetails({ db: f.db, useDb: true }, { order_id: 'a', order_hash: 'b', details: {} });
    await saveListingDetails({ db: f.db, useDb: true }, { listing_pda: 'p', terms_hash: 'h', details: {} });
    expect(f.calls.map((c) => [c.table, c.ops[0][0]])).toEqual([
      ['order_details', 'insert'],
      ['listing_details', 'insert'],
    ]);
    const failing = fakeDb(() => ({ data: null, error: { message: 'rls' } }));
    await expect(saveOrderDetails({ db: failing.db, useDb: true }, { order_id: 'a', order_hash: 'b', details: {} })).rejects.toThrow(/rls/);
  });

  it('shows a listing description only when it hashes to the on-chain terms_hash', async () => {
    const details = { v: 1, title: 'T', description: 'Pick up at gate', city: 'LV', priceUsdcBase: '1' };
    const good = sha256Hex(canonicalJson(details));
    const f = fakeDb(() => ({ data: { details }, error: null }));
    expect(await fetchListingDescription(deps(f.db, true), { pda: 'P', termsHashHex: good })).toEqual({ description: 'Pick up at gate', city: 'LV' });
    expect(await fetchListingDescription(deps(f.db, true), { pda: 'P', termsHashHex: '00'.repeat(32) })).toBeNull();
  });
});

describe('reads: on-chain fallback', () => {
  const lister = newKey();
  const listingPda = newKey();
  const closedPda = newKey();
  const listings = [
    { pubkey: listingPda, account: accountInfo(ids.marketplace, listingData({ lister, usdcMint: DEVNET_USDC_MINT, title: 'Walk', price: 5_000_000n, status: ListingStatus.Open, expiresAt: BigInt(NOW / 1000 + 3600) })) },
    { pubkey: closedPda, account: accountInfo(ids.marketplace, listingData({ lister, usdcMint: DEVNET_USDC_MINT, title: 'Old', price: 1n, status: ListingStatus.Open, expiresAt: BigInt(NOW / 1000 - 1) })) },
    { pubkey: newKey(), account: accountInfo(ids.marketplace, Buffer.concat([disc('Listing'), Buffer.alloc(3)])) },
  ];

  it('listings via getProgramAccounts filtered by the Listing discriminator; expired and undecodable ones dropped', async () => {
    const gpa = vi.fn(async () => listings);
    const f = fakeDb();
    const out = await fetchOpenListings(deps(f.db, false, { getProgramAccounts: gpa as unknown as Connection['getProgramAccounts'] }));
    expect(f.calls).toHaveLength(0);
    expect(out.map((l) => l.pda)).toEqual([listingPda.toBase58()]);
    expect(out[0]).toMatchObject({ title: 'Walk', priceUsdcBase: 5_000_000n, lister: lister.toBase58(), source: 'chain' });
    const [programId, cfg] = gpa.mock.calls[0] as unknown as [PublicKey, { filters: unknown[] }];
    expect(programId.equals(ids.marketplace)).toBe(true);
    expect(cfg.filters).toEqual([{ memcmp: { offset: 0, bytes: base58Encode(accountDiscriminator('marketplace', 'listing')) } }]);
    expect(Buffer.from(accountDiscriminator('marketplace', 'listing'))).toEqual(disc('Listing'));
  });

  it('falls back to the chain when the mirror errors', async () => {
    const f = fakeDb(() => ({ data: null, error: { message: 'boom' } }));
    const gpa = vi.fn(async () => listings);
    const out = await fetchOpenListings(deps(f.db, true, { getProgramAccounts: gpa as unknown as Connection['getProgramAccounts'] }));
    expect(out).toHaveLength(1);
  });

  it('escrow memcmp offsets point at customer and expected_assistant', async () => {
    const customer = newKey();
    const expected = newKey();
    const data = escrowData({ customer, expectedAssistant: expected, usdcMint: DEVNET_USDC_MINT, amount: 3n, status: EscrowStatus.Funded });
    expect(data.subarray(ESCROW_CUSTOMER_OFFSET, ESCROW_CUSTOMER_OFFSET + 32)).toEqual(customer.toBuffer());
    expect(data.subarray(ESCROW_EXPECTED_ASSISTANT_OFFSET, ESCROW_EXPECTED_ASSISTANT_OFFSET + 32)).toEqual(expected.toBuffer());

    const pda = newKey();
    const gpa = vi.fn(async () => [{ pubkey: pda, account: accountInfo(ids.escrow, data) }]);
    const f = fakeDb();
    const orders = await fetchMyOrders(deps(f.db, false, { getProgramAccounts: gpa as unknown as Connection['getProgramAccounts'] }), customer.toBase58());
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ escrow: pda.toBase58(), status: 'funded', amountUsdcBase: 3n, assistant: null, source: 'chain' });
    const filters = gpa.mock.calls.map((c) => (c as unknown as [PublicKey, { filters: Array<{ memcmp: { offset: number; bytes: string } }> }])[1].filters[1].memcmp);
    expect(filters).toEqual([
      { offset: ESCROW_CUSTOMER_OFFSET, bytes: customer.toBase58() },
      { offset: ESCROW_EXPECTED_ASSISTANT_OFFSET, bytes: customer.toBase58() },
    ]);
  });

  it('fetchOrder: mirror row, or the escrow account; preferChain reads the chain but keeps the mirror uuid', async () => {
    const customer = newKey();
    const escrow = newKey();
    const acc = accountInfo(ids.escrow, escrowData({ customer, expectedAssistant: newKey(), usdcMint: DEVNET_USDC_MINT, amount: 7n, status: EscrowStatus.InProgress, deliverableHash: fill(6) }));
    const getAccountInfo = vi.fn(async () => acc);
    const mirror = fakeDb(() => ({ data: orderRow({ escrow_pda: escrow.toBase58() }), error: null }));
    expect((await fetchOrder(deps(mirror.db, true, { getAccountInfo } as Partial<Connection>), escrow.toBase58()))?.status).toBe('funded');
    expect(getAccountInfo).not.toHaveBeenCalled();
    const fresh = await fetchOrder(deps(mirror.db, true, { getAccountInfo } as Partial<Connection>), escrow.toBase58(), { preferChain: true });
    expect(fresh).toMatchObject({ status: 'in_progress', orderUuid: '11111111-2222-4333-8444-555555555555', deliverableHashHex: '06'.repeat(32) });
    const empty = fakeDb(() => ({ data: null, error: null }));
    expect((await fetchOrder(deps(empty.db, true, { getAccountInfo } as Partial<Connection>), escrow.toBase58()))?.source).toBe('chain');
    const gone = await fetchOrder(deps(empty.db, true, { getAccountInfo: vi.fn(async () => null) } as Partial<Connection>), escrow.toBase58());
    expect(gone).toBeNull();
  });

  it('hasOpenCase: disputes mirror, else the case PDA on-chain', async () => {
    const opened = fakeDb(() => ({ data: { status: 'opened' }, error: null }));
    expect(await hasOpenCase(deps(opened.db, true), newKey().toBase58())).toBe(true);
    const none = fakeDb(() => ({ data: null, error: null }));
    expect(await hasOpenCase(deps(none.db, true, { getAccountInfo: vi.fn(async () => null) } as Partial<Connection>), newKey().toBase58())).toBe(false);
  });

  it('orderFromAccount maps a zero assistant to null and hashes to hex', () => {
    const o = orderFromAccount('P', {
      customer: newKey(),
      assistant: PublicKey.default,
      expectedAssistant: newKey(),
      orderId: fill(1),
      listingId: fill(2),
      orderHash: fill(3),
      termsHash: fill(4),
      deliverableHash: new Uint8Array(32),
      usdcMint: DEVNET_USDC_MINT,
      amount: 1n,
      status: EscrowStatus.Refunded,
      createdAt: 1n,
      fundedAt: 2n,
      acceptedAt: 0n,
      deliveredAt: 0n,
      disputedAt: 0n,
      resolvedAt: 5n,
      frozen: false,
      bump: 1,
    });
    expect(o).toMatchObject({ assistant: null, status: 'refunded', deliverableHashHex: null, orderIdHex: bytesToHex(fill(1)), updatedAt: 5000 });
  });
});
