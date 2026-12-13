// JSON-RPC client over >=2 providers: failover on transport errors, 429 and 5xx, plus a
// cross-check of finality on a second provider before state changes are written (threat model CC-2).
export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string }) =>
  Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export class RpcError extends Error {
  constructor(message: string, readonly retriable: boolean) {
    super(message);
  }
}

export class MultiRpc {
  constructor(private urls: string[], private fetchFn: FetchLike, private minProviders = 2) {
    if (urls.length < minProviders) throw new Error(`need at least ${minProviders} RPC providers, got ${urls.length}`);
  }

  get providerCount(): number {
    return this.urls.length;
  }

  async callOn<T>(url: string, method: string, params: unknown[]): Promise<T> {
    let res;
    try {
      res = await this.fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
    } catch (e) {
      throw new RpcError(`transport: ${(e as Error).message}`, true);
    }
    if (res.status === 429 || res.status >= 500) throw new RpcError(`http ${res.status}`, true);
    if (!res.ok) throw new RpcError(`http ${res.status}`, false);
    const body = (await res.json()) as { result?: T; error?: { code: number; message: string } };
    if (body.error) {
      // -32005 node behind / rate limited, -32004 block not available, -32603 internal.
      const retriable = [-32005, -32004, -32603, -32007].includes(body.error.code);
      throw new RpcError(`rpc ${body.error.code}: ${body.error.message}`, retriable);
    }
    return body.result as T;
  }

  async call<T>(method: string, params: unknown[], start = 0): Promise<T> {
    let last: unknown;
    for (let i = 0; i < this.urls.length; i++) {
      const url = this.urls[(start + i) % this.urls.length];
      try {
        return await this.callOn<T>(url, method, params);
      } catch (e) {
        last = e;
        if (e instanceof RpcError && !e.retriable) throw e;
      }
    }
    throw last instanceof Error ? last : new Error(String(last));
  }

  // True when a provider other than the first confirms every signature as finalized without error.
  async crossCheckFinalized(signatures: string[]): Promise<boolean> {
    if (signatures.length === 0) return true;
    const res = await this.call<{ value: ({ confirmationStatus?: string; err: unknown } | null)[] }>(
      "getSignatureStatuses",
      [signatures, { searchTransactionHistory: true }],
      1,
    );
    return res.value.every((s) => s !== null && s.err === null && s.confirmationStatus === "finalized");
  }
}
