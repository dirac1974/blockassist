import { decodeEscrowAccount, decodeListingAccount } from "./accounts.ts";
import { fromB64 } from "./codec.ts";
import { parseEvents, type ParsedEvent, type TxResult } from "./events.ts";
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
  account?: Record<string, unknown>;
}

export interface HintPayload {
  escrow_pda: string;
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

async function fetchAccountData(rpc: MultiRpc, address: string): Promise<Uint8Array | null> {
  const res = await rpc.call<{ value: { data: [string, string] } | null }>("getAccountInfo", [
    address,
    { encoding: "base64", commitment: "finalized" },
  ]);
  return res.value ? fromB64(res.value.data[0]) : null;
}

// Creation events lack the immutable account fields the mirror needs; read the account once.
async function creationAccount(rpc: MultiRpc, e: ParsedEvent): Promise<Record<string, unknown> | undefined> {
  if (e.name === "EscrowEvent" && e.data.from === "initialized" && e.data.to === "initialized") {
    const data = await fetchAccountData(rpc, e.data.escrow as string);
    return data ? { ...decodeEscrowAccount(data) } : undefined;
  }
  if (e.name === "ListingEvent" && e.data.from === "open" && e.data.to === "open") {
    const data = await fetchAccountData(rpc, e.data.listing as string);
    return data ? { ...decodeListingAccount(data) } : undefined;
  }
  return undefined;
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
  // The signature was listed as finalized, so a missing transaction is a lagging node, not "no events".
  if (!tx?.meta) throw new Error(`transaction ${signature} not available yet`);
  let inserted = 0;
  for (const e of parseEvents(tx, ids)) {
    const payload: IngestPayload = {
      signature,
      event_index: e.event_index,
      slot: tx.slot,
      block_time: tx.blockTime,
      program: e.program,
      name: e.name,
      data: e.data,
    };
    const account = await creationAccount(rpc, e);
    if (account) payload.account = account;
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
    if (!tx) continue;
    for (const e of parseEvents(tx, ids)) {
      if (e.program !== "escrow" || e.name !== "EscrowEvent") continue;
      await store.hint({ escrow_pda: e.data.escrow as string, state: e.data.to as string, slot: tx.slot, signature: s.signature });
      n++;
    }
  }
  return n;
}
