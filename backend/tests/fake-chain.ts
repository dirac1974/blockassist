import type { FetchLike } from "../supabase/functions/_shared/rpc.ts";
import { type FakeIx, txWith } from "./idl.ts";

export interface FakeTx {
  signature: string;
  slot: number;
  blockTime: number;
  err?: unknown;
  programId: string;
  inner: FakeIx[];
}

// In-memory Solana JSON-RPC: enough of getSignaturesForAddress / getTransaction / getAccountInfo /
// getSignatureStatuses for the indexer. A tx is one top-level instruction to
// programId; like on Solana it is listed under every program it invokes.
export class FakeChain {
  txs: FakeTx[] = [];
  accounts = new Map<string, Buffer>();
  calls: { url: string; method: string }[] = [];
  failUrls = new Set<string>();
  notFinalizedOn = new Set<string>();
  missing = new Set<string>(); // listed, but getTransaction still answers null

  fetch: FetchLike = async (url, init) => {
    const { method, params } = JSON.parse(init.body) as { method: string; params: unknown[] };
    this.calls.push({ url, method });
    if (this.failUrls.has(url)) return { ok: false, status: 503, json: async () => ({}) };
    const result = this.handle(url, method, params);
    return { ok: true, status: 200, json: async () => ({ jsonrpc: "2.0", id: 1, result }) };
  };

  private handle(url: string, method: string, params: unknown[]): unknown {
    switch (method) {
      case "getSignaturesForAddress": {
        const [address, opts] = params as [string, { limit: number; until?: string; before?: string }];
        let list = this.txs.filter((t) => t.programId === address || t.inner.some((ix) => ix.programId === address)).slice().reverse();
        if (opts.before) list = list.slice(list.findIndex((t) => t.signature === opts.before) + 1);
        if (opts.until) {
          const i = list.findIndex((t) => t.signature === opts.until);
          if (i >= 0) list = list.slice(0, i);
        }
        return list.slice(0, opts.limit).map((t) => ({ signature: t.signature, slot: t.slot, err: t.err ?? null, blockTime: t.blockTime }));
      }
      case "getTransaction": {
        const t = this.txs.find((x) => x.signature === params[0]);
        return t && !this.missing.has(t.signature) ? txWith([t.inner], t) : null;
      }
      case "getAccountInfo": {
        const data = this.accounts.get(params[0] as string);
        return { value: data ? { data: [data.toString("base64"), "base64"] } : null };
      }
      case "getSignatureStatuses": {
        const sigs = params[0] as string[];
        return {
          value: sigs.map((s) => {
            const t = this.txs.find((x) => x.signature === s);
            if (!t) return null;
            return { err: t.err ?? null, confirmationStatus: this.notFinalizedOn.has(url) ? "confirmed" : "finalized" };
          }),
        };
      }
      default:
        throw new Error(`fake rpc: ${method}`);
    }
  }
}
