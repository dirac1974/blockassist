import type { SupabaseClient } from '@supabase/supabase-js';

export type Call = { table: string; ops: Array<[string, unknown[]]> };
type Result = { data: unknown; error: { message: string; code?: string } | null };

// Records every builder call per from(table); resolves with what respond(call) returns.
export function fakeDb(respond: (call: Call) => Result = () => ({ data: null, error: null })) {
  const calls: Call[] = [];
  const channels: Array<{ name: string; ons: unknown[][]; subscribed: boolean }> = [];
  const removed: unknown[] = [];
  const uploads: Array<{ bucket: string; path: string; body: unknown; opts: unknown }> = [];
  let uploadError: { message: string; statusCode?: string } | null = null;

  const builder = (call: Call): unknown => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'or', 'order', 'limit', 'insert', 'is', 'in']) {
      b[m] = (...args: unknown[]) => {
        call.ops.push([m, args]);
        return b;
      };
    }
    b.maybeSingle = () => {
      call.ops.push(['maybeSingle', []]);
      return Promise.resolve(respond(call));
    };
    b.then = (ok: (r: Result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(respond(call)).then(ok, bad);
    return b;
  };

  const db = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      return builder(call);
    },
    channel(name: string) {
      const ch = { name, ons: [] as unknown[][], subscribed: false };
      channels.push(ch);
      const api = {
        on: (...args: unknown[]) => {
          ch.ons.push(args);
          return api;
        },
        subscribe: () => {
          ch.subscribed = true;
          return api;
        },
        ch,
      };
      return api;
    },
    removeChannel(ch: unknown) {
      removed.push(ch);
      return Promise.resolve('ok');
    },
    storage: {
      from(bucket: string) {
        return {
          upload: (path: string, body: unknown, opts: unknown) => {
            uploads.push({ bucket, path, body, opts });
            return Promise.resolve({ data: uploadError ? null : { path }, error: uploadError });
          },
        };
      },
    },
  };
  return {
    db: db as unknown as SupabaseClient,
    calls,
    channels,
    removed,
    uploads,
    failUploads(e: { message: string; statusCode?: string } | null) {
      uploadError = e;
    },
  };
}
