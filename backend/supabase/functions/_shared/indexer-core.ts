import { decodeEscrowAccount, decodeListingAccount } from "./accounts.ts";
import { fromB64, fromHex } from "./codec.ts";
import { attachKeys, parseLogs, type ParsedEvent } from "./events.ts";
import { escrowPda, listingPda } from "./pda.ts";
import type { ProgramIds, ProgramName } from "./programs.ts";
import type { MultiRpc } from "./rpc.ts";

export interface IngestPayload {
  signature: string;
  event_index: number;
  slot: number;
  block_time: number | null;
  program: ProgramName;
  name: string;
  data: Record<string, unknown>;
  account_keys: string[];
  escrow_pda?: string;
  listing_pda?: string;
  account?: Record<string, unknown>;
}

export interface HintPayload {
  order_id: string;
  account_keys: string[];
  state: string;
  slot: number;
  signature: string;
}

export interface IndexerStore {
  getCursor(programId: string): Promise<string | null>;
  setCursor(programId: string, signature: string, slot: number): Promise<void>;
  ingest(p: IngestPayload): Promise<"inserted" | "duplicate">;
  hint(p: HintPayload): Promise<void>;
}

interface SigInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
}

interface TxResult {
  slot: number;
  blockTime: number | null;
  meta: { err: unknown; logMessages: string[] | null; loadedAddresses?: { writable: string[]; readonly: string[] } } | null;
  transaction: { message: { accountKeys: (string | { pubkey: string })[] } };
}

export function accountKeysOf(tx: TxResult): string[] {
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const loaded = tx.meta?.loadedAddresses;
  return loaded ? [...keys, ...loaded.writable, ...loaded.readonly] : keys;
}

async function fetchAccountData(rpc: MultiRpc, address: string): Promise<Uint8Array | null> {
  const res = await rpc.call<{ value: { data: [string, string] } | null }>("getAccountInfo", [
    address,
    { encoding: "base64", commitment: "finalized" },
  ]);
  return res.value ? fromB64(res.value.data[0]) : null;
}

async function enrich(rpc: MultiRpc, ids: ProgramIds, e: ParsedEvent, payload: IngestPayload): Promise<void> {
  if (e.program === "escrow" && e.name === "EscrowEvent" && e.data.from === "initialized" && e.data.to === "initialized") {
    const pda = escrowPda(fromHex(e.data.order_id as string), e.data.actor as string, ids.escrow);
    payload.escrow_pda = pda;
    const data = await fetchAccountData(rpc, pda);
    if (data) payload.account = { ...decodeEscrowAccount(data) };
  }
  if (e.program === "marketplace" && e.name === "ListingEvent" && e.data.from === "open" && e.data.to === "open") {
    const pda = listingPda(fromHex(e.data.listing_id as string), e.data.actor as string, ids.marketplace);
    payload.listing_pda = pda;
    const data = await fetchAccountData(rpc, pda);
    if (data) payload.account = { ...decodeListingAccount(data) };
  }
}

export async function processTransaction(
  rpc: MultiRpc,
  ids: ProgramIds,
  store: IndexerStore,
  signature: string,
): Promise<number> {
  const tx = await rpc.call<TxResult | null>("getTransaction", [
    signature,
    { commitment: "finalized", maxSupportedTransactionVersion: 0, encoding: "json" },
  ]);
  if (!tx || !tx.meta || tx.meta.err !== null) return 0;
  const keys = accountKeysOf(tx);
  const events = attachKeys(parseLogs(tx.meta.logMessages ?? [], ids));
  let inserted = 0;
  for (const e of events) {
    const payload: IngestPayload = {
      signature,
      event_index: e.event_index,
      slot: tx.slot,
      block_time: tx.blockTime,
      program: e.program,
      name: e.name,
      data: e.data,
      account_keys: keys,
    };
    await enrich(rpc, ids, e, payload);
    if ((await store.ingest(payload)) === "inserted") inserted++;
  }
  return inserted;
}

// One finalized pass over a program's signatures, oldest first, resuming from the stored cursor.
export async function syncProgram(
  rpc: MultiRpc,
  ids: ProgramIds,
  store: IndexerStore,
  program: ProgramName,
  opts: { pageLimit?: number; maxPages?: number; maxTransactions?: number } = {},
): Promise<{ transactions: number; events: number; remaining: number }> {
  const programId = ids[program];
  const until = await store.getCursor(programId);
  const pageLimit = opts.pageLimit ?? 1000;
  const maxPages = opts.maxPages ?? 200;
  const maxTransactions = opts.maxTransactions ?? 200;
  const sigs: SigInfo[] = [];
  let before: string | undefined;
  let exhausted = false;
  for (let page = 0; page < maxPages; page++) {
    const batch = await rpc.call<SigInfo[]>("getSignaturesForAddress", [
      programId,
      { limit: pageLimit, commitment: "finalized", ...(until ? { until } : {}), ...(before ? { before } : {}) },
    ]);
    sigs.push(...batch);
    if (batch.length < pageLimit) {
      exhausted = true;
      break;
    }
    before = batch[batch.length - 1].signature;
  }
  // The cursor only moves forward over a contiguous run starting at the old cursor, so an
  // incomplete walk back to it would leave a gap: refuse instead.
  if (!exhausted) throw new Error(`backlog exceeds ${maxPages * pageLimit} signatures; run a backfill`);
  const ordered = sigs.reverse().slice(0, maxTransactions);
  const ok = ordered.filter((s) => s.err === null);
  if (ok.length > 0 && !(await rpc.crossCheckFinalized(ok.slice(-256).map((s) => s.signature)))) {
    throw new Error("second RPC provider did not confirm finality; refusing to write state");
  }
  let events = 0;
  let transactions = 0;
  for (const s of ordered) {
    if (s.err === null) {
      events += await processTransaction(rpc, ids, store, s.signature);
      transactions++;
    }
    await store.setCursor(programId, s.signature, s.slot);
  }
  return { transactions, events, remaining: sigs.length - ordered.length };
}

// Confirmed-commitment pass: UI hints only, never state.
export async function hintRecent(rpc: MultiRpc, ids: ProgramIds, store: IndexerStore, limit = 50): Promise<number> {
  const sigs = await rpc.call<SigInfo[]>("getSignaturesForAddress", [ids.escrow, { limit, commitment: "confirmed" }]);
  let n = 0;
  for (const s of sigs.reverse()) {
    if (s.err !== null) continue;
    const tx = await rpc.call<TxResult | null>("getTransaction", [
      s.signature,
      { commitment: "confirmed", maxSupportedTransactionVersion: 0, encoding: "json" },
    ]);
    if (!tx?.meta || tx.meta.err !== null) continue;
    const keys = accountKeysOf(tx);
    for (const e of parseLogs(tx.meta.logMessages ?? [], ids)) {
      if (e.program !== "escrow" || e.name !== "EscrowEvent") continue;
      await store.hint({ order_id: e.data.order_id as string, account_keys: keys, state: e.data.to as string, slot: tx.slot, signature: s.signature });
      n++;
    }
  }
  return n;
}
