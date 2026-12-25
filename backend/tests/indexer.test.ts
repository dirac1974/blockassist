import { beforeEach, describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import type { PGlite } from "@electric-sql/pglite";
import { hintRecent, type IndexerStore, type IngestPayload, syncProgram } from "../supabase/functions/_shared/indexer-core.ts";
import { MultiRpc, RpcError } from "../supabase/functions/_shared/rpc.ts";
import { DEFAULT_PROGRAM_IDS as IDS } from "../supabase/functions/_shared/programs.ts";
import { emitCpi, encodeAccount, type FakeIx, type Values } from "./idl.ts";
import { FakeChain } from "./fake-chain.ts";
import { freshDb } from "./db.ts";

const URLS = ["https://rpc-a.invalid", "https://rpc-b.invalid"];
const customer = Keypair.generate().publicKey.toBase58();
const assistant = Keypair.generate().publicKey.toBase58();
const mint = Keypair.generate().publicKey.toBase58();
const orderId = Buffer.alloc(32, 0x5a);
const pda = Keypair.generate().publicKey.toBase58();
const ZERO_KEY = "11111111111111111111111111111111";

const escrowAccount = (): Buffer =>
  encodeAccount("escrow", "Escrow", {
    customer, assistant: ZERO_KEY, expected_assistant: assistant, order_id: orderId, listing_id: Buffer.alloc(32, 0x11),
    order_hash: Buffer.alloc(32, 2), terms_hash: Buffer.alloc(32, 3), deliverable_hash: Buffer.alloc(32), usdc_mint: mint,
    amount: 20_000_000n, state: "Initialized", created_at: 1n, funded_at: 0n, accepted_at: 0n, delivered_at: 0n,
    disputed_at: 0n, resolved_at: 0n, bump: 254n,
  });

const transition = (from: string, to: string, actor: string): FakeIx =>
  emitCpi("escrow", "EscrowEvent", { escrow: pda, order_id: orderId, from, to, actor, slot: 1n });
const detail = (name: string, values: Values): FakeIx => emitCpi("escrow", name, { escrow: pda, ...values });

function happyChain(): FakeChain {
  const c = new FakeChain();
  c.accounts.set(pda, escrowAccount());
  const add = (signature: string, slot: number, inner: FakeIx[], err?: unknown) =>
    c.txs.push({ signature, slot, blockTime: 1_765_000_000 + slot, programId: IDS.escrow, inner, err });
  add("s1", 10, [transition("Initialized", "Initialized", customer)]);
  add("s2", 11, [transition("Initialized", "Funded", customer), detail("EscrowFunded", { amount: 20_000_000n })]);
  add("sFail", 12, [transition("Funded", "Cancelled", customer)], { InstructionError: [0, "Custom"] });
  add("s3", 13, [transition("Funded", "InProgress", assistant)]);
  return c;
}

class MemoryStore implements IndexerStore {
  cursor = new Map<string, string>();
  ingested: IngestPayload[] = [];
  seen = new Set<string>();
  async getCursor(p: string) { return this.cursor.get(p) ?? null; }
  async setCursor(p: string, s: string) { this.cursor.set(p, s); }
  async ingest(p: IngestPayload) {
    const k = `${p.signature}:${p.event_index}`;
    if (this.seen.has(k)) return "duplicate" as const;
    this.seen.add(k);
    this.ingested.push(p);
    return "inserted" as const;
  }
  async hint() {}
}

class PgStore implements IndexerStore {
  constructor(private db: PGlite) {}
  async getCursor(p: string) { return (await this.db.query<{ c: string | null }>("select public.get_indexer_cursor($1) as c", [p])).rows[0].c; }
  async setCursor(p: string, s: string, slot: number) { await this.db.query("select public.set_indexer_cursor($1, $2, $3)", [p, s, slot]); }
  async ingest(p: IngestPayload) {
    return (await this.db.query<{ r: "inserted" | "duplicate" }>("select public.ingest_chain_event($1::jsonb) as r", [JSON.stringify(p)])).rows[0].r;
  }
  async hint(p: Parameters<IndexerStore["hint"]>[0]) { await this.db.query("select public.set_state_hint($1::jsonb)", [JSON.stringify(p)]); }
}

describe("MultiRpc", () => {
  it("needs at least two providers", () => {
    expect(() => new MultiRpc([URLS[0]], new FakeChain().fetch)).toThrow(/at least 2/);
  });
  it("fails over on 5xx", async () => {
    const c = happyChain();
    c.failUrls.add(URLS[0]);
    const rpc = new MultiRpc(URLS, c.fetch);
    const sigs = await rpc.call<unknown[]>("getSignaturesForAddress", [IDS.escrow, { limit: 10 }]);
    expect(sigs).toHaveLength(4);
    expect(c.calls.map((x) => x.url)).toEqual(URLS);
  });
  it("does not retry non-retriable errors", async () => {
    const rpc = new MultiRpc(URLS, async () => ({ ok: false, status: 400, json: async () => ({}) }));
    await expect(rpc.call("getSlot", [])).rejects.toBeInstanceOf(RpcError);
  });
  it("cross-checks finality on the second provider", async () => {
    const c = happyChain();
    const rpc = new MultiRpc(URLS, c.fetch);
    expect(await rpc.crossCheckFinalized(["s1"])).toBe(true);
    expect(c.calls.at(-1)?.url).toBe(URLS[1]);
    c.notFinalizedOn.add(URLS[1]);
    expect(await rpc.crossCheckFinalized(["s1"])).toBe(false);
  });
});

describe("syncProgram (memory store)", () => {
  it("ingests oldest first, skips failed txs, advances the cursor, enriches init", async () => {
    const c = happyChain();
    const store = new MemoryStore();
    const res = await syncProgram(new MultiRpc(URLS, c.fetch), IDS, store, "escrow");
    expect(res).toEqual({ transactions: 3, events: 4, remaining: 0 });
    expect(store.ingested.map((p) => `${p.signature}:${p.name}`)).toEqual(["s1:EscrowEvent", "s2:EscrowEvent", "s2:EscrowFunded", "s3:EscrowEvent"]);
    expect(store.ingested[0].account).toMatchObject({ expected_assistant: assistant, amount: "20000000" });
    expect(store.ingested.map((p) => p.data.escrow)).toEqual([pda, pda, pda, pda]);
    expect(store.ingested.map((p) => p.event_index)).toEqual([0, 0, 1, 0]);
    expect(store.cursor.get(IDS.escrow)).toBe("s3");
    const again = await syncProgram(new MultiRpc(URLS, c.fetch), IDS, store, "escrow");
    expect(again.transactions).toBe(0);
  });

  it("refuses to write when the second provider does not confirm finality", async () => {
    const c = happyChain();
    c.notFinalizedOn.add(URLS[1]);
    const store = new MemoryStore();
    await expect(syncProgram(new MultiRpc(URLS, c.fetch), IDS, store, "escrow")).rejects.toThrow(/finality/);
    expect(store.ingested).toHaveLength(0);
  });

  it("does not advance past a listed transaction the node cannot return yet", async () => {
    const c = happyChain();
    c.missing.add("s2");
    const store = new MemoryStore();
    const rpc = new MultiRpc(URLS, c.fetch);
    await expect(syncProgram(rpc, IDS, store, "escrow")).rejects.toThrow(/s2 not available/);
    expect(store.cursor.get(IDS.escrow)).toBe("s1");
    c.missing.clear();
    await syncProgram(rpc, IDS, store, "escrow");
    expect(store.ingested.map((p) => p.signature)).toEqual(["s1", "s2", "s2", "s3"]);
  });

  it("refuses an incomplete walk back to the cursor (no gaps)", async () => {
    const c = happyChain();
    await expect(syncProgram(new MultiRpc(URLS, c.fetch), IDS, new MemoryStore(), "escrow", { pageLimit: 1, maxPages: 2 })).rejects.toThrow(/backfill/);
  });

  it("caps work per run and resumes", async () => {
    const c = happyChain();
    const store = new MemoryStore();
    const rpc = new MultiRpc(URLS, c.fetch);
    const first = await syncProgram(rpc, IDS, store, "escrow", { maxTransactions: 2 });
    expect(first.remaining).toBe(2);
    expect(store.cursor.get(IDS.escrow)).toBe("s2");
    await syncProgram(rpc, IDS, store, "escrow", { maxTransactions: 2 });
    expect(store.cursor.get(IDS.escrow)).toBe("s3");
    expect(store.ingested.map((p) => p.signature)).toEqual(["s1", "s2", "s2", "s3"]);
  });
});

describe("indexer end to end on PGlite", () => {
  let db: PGlite;
  beforeEach(async () => {
    db = await freshDb();
  });

  it("mirrors escrow state; re-running from scratch is idempotent", async () => {
    const c = happyChain();
    const rpc = new MultiRpc(URLS, c.fetch);
    const store = new PgStore(db);
    await syncProgram(rpc, IDS, store, "escrow");
    const order = async () => (await db.query<{ state: string; amount_usdc_base: string; assistant_wallet: string }>(
      "select state::text, amount_usdc_base::text, assistant_wallet::text from orders where escrow_pda = $1", [pda])).rows[0];
    expect(await order()).toEqual({ state: "in_progress", amount_usdc_base: "20000000", assistant_wallet: assistant });

    // Lose the cursor (crash / redeploy) and replay everything: no change, no duplicates.
    await db.exec("delete from indexer_cursors");
    const replay = await syncProgram(rpc, IDS, store, "escrow");
    expect(replay.events).toBe(0);
    expect(await order()).toMatchObject({ state: "in_progress" });
    const n = (await db.query<{ n: number }>("select count(*)::int as n from chain_events")).rows[0].n;
    expect(n).toBe(4);
  });

  it("confirmed hints never change state", async () => {
    const c = happyChain();
    const rpc = new MultiRpc(URLS, c.fetch);
    const store = new PgStore(db);
    const s3 = c.txs.pop()!;
    await syncProgram(rpc, IDS, store, "escrow");
    c.txs.push(s3);
    await hintRecent(rpc, IDS, store);
    const row = (await db.query<{ state: string; state_hint: string }>("select state::text, state_hint::text from orders")).rows[0];
    expect(row).toEqual({ state: "funded", state_hint: "in_progress" });
  });

  it("links a case indexed before its order because of an escrow backlog (S3)", async () => {
    const c = happyChain();
    c.txs.unshift({ signature: "s0", slot: 9, blockTime: 1_765_000_009, programId: IDS.escrow, inner: [emitCpi("escrow", "PauseChanged", { paused: false, admin: customer })] });
    c.txs.push({
      signature: "d1", slot: 14, blockTime: 1_765_000_014, programId: IDS.dispute,
      inner: [emitCpi("dispute", "CaseOpened", {
        case: Keypair.generate().publicKey.toBase58(), escrow: pda, opener: customer, bond_amount: 10_000_000n,
        evidence_deadline: 1_765_172_814n, ruling_deadline: 1_766_209_614n, collateral_locked: false,
      })],
    });
    const rpc = new MultiRpc(URLS, c.fetch);
    const store = new PgStore(db);
    const linked = async () => (await db.query<{ linked: boolean }>(
      "select d.order_uuid is not distinct from (select id from orders where escrow_pda = d.escrow_pda) and d.order_uuid is not null as linked from disputes d")).rows;
    // One indexer run: the escrow pass hits its cap, then the dispute pass sees the case.
    expect((await syncProgram(rpc, IDS, store, "escrow", { maxTransactions: 1 })).remaining).toBeGreaterThan(0);
    await syncProgram(rpc, IDS, store, "dispute");
    expect(await linked()).toEqual([{ linked: false }]);
    await syncProgram(rpc, IDS, store, "escrow");
    expect(await linked()).toEqual([{ linked: true }]);
  });
});
