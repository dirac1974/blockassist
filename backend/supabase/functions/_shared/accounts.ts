import { BorshReader, bytesEqual, discriminator } from "./codec.ts";
import { ESCROW_STATES, LISTING_STATES } from "./events.ts";

export interface EscrowAccount {
  customer: string;
  assistant: string;
  expected_assistant: string;
  order_id: string;
  listing_id: string;
  order_hash: string;
  terms_hash: string;
  deliverable_hash: string;
  usdc_mint: string;
  amount: string;
  state: string;
  created_at: number;
}

export interface ListingAccount {
  lister: string;
  taker: string;
  listing_id: string;
  terms_hash: string;
  usdc_mint: string;
  price_usdc_base: string;
  title: string;
  state: string;
  created_at: number;
  expires_at: number;
}

function reader(data: Uint8Array, name: string): BorshReader {
  if (data.length < 8 || !bytesEqual(data.slice(0, 8), discriminator("account", name))) {
    throw new Error(`not a ${name} account`);
  }
  return new BorshReader(data.slice(8));
}

export function decodeEscrowAccount(data: Uint8Array): EscrowAccount {
  const r = reader(data, "Escrow");
  return {
    customer: r.pubkey(),
    assistant: r.pubkey(),
    expected_assistant: r.pubkey(),
    order_id: r.hex32(),
    listing_id: r.hex32(),
    order_hash: r.hex32(),
    terms_hash: r.hex32(),
    deliverable_hash: r.hex32(),
    usdc_mint: r.pubkey(),
    amount: r.u64(),
    state: ESCROW_STATES[r.u8()],
    created_at: r.i64(),
  };
}

export function decodeListingAccount(data: Uint8Array): ListingAccount {
  const r = reader(data, "Listing");
  const lister = r.pubkey();
  const taker = r.pubkey();
  const listing_id = r.hex32();
  const terms_hash = r.hex32();
  const usdc_mint = r.pubkey();
  const price_usdc_base = r.u64();
  const title = r.string();
  const state = LISTING_STATES[r.u8()];
  const created_at = r.i64();
  const expires_at = r.i64();
  return { lister, taker, listing_id, terms_hash, usdc_mint, price_usdc_base, title, state, created_at, expires_at };
}
