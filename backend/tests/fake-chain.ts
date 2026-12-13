import type { FetchLike } from "../supabase/functions/_shared/rpc.ts";

export interface FakeTx {
  signature: string;
  slot: number;
  blockTime: number;
  err?: unknown;
  logs: string[];
  accountKeys: string[];
}

// In-memory Solana JSON-RPC: enough of getSignaturesForAddress / getTransaction / getAccountInfo /
// getSignatureStatuses for the indexer. Every tx is listed under every program in its account keys.
export class FakeChain {
  txs: FakeTx[] = [];
  accounts = new Map<string, Buffer>();
  calls: { url: string; method: string }[] = [];
  failUrls = new Set<string>();
  notFinalizedOn = new Set<string>();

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
        let list = this.txs.filter((t) => t.accountKeys.includes(address)).slice().reverse();
        if (opts.before) list = list.slice(list.findIndex((t) => t.signature === opts.before) + 1);
        if (opts.until) {
          const i = list.findIndex((t) => t.signature === opts.until);
          if (i >= 0) list = list.slice(0, i);
        }
        return list.slice(0, opts.limit).map((t) => ({ signature: t.signature, slot: t.slot, err: t.err ?? null, blockTime: t.blockTime }));
      }
      case "getTransaction": {
        const t = this.txs.find((x) => x.signature === params[0]);
        if (!t) return null;
        return {
          slot: t.slot,
          blockTime: t.blockTime,
          meta: { err: t.err ?? null, logMessages: t.logs, loadedAddresses: { writable: [], readonly: [] } },
          transaction: { message: { accountKeys: t.accountKeys } },
        };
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
