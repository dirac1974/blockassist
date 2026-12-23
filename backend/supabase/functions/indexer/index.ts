// Indexer: polls getSignaturesForAddress for each program (finalized), decodes emit_cpi!
// events from inner instructions and upserts them idempotently through public.ingest_chain_event; then a confirmed pass for
// UI hints; then kicks notify. Invoke every 15-30 s from pg_cron / an external scheduler.
import { hintRecent, type IndexerStore, syncProgram } from "../_shared/indexer-core.ts";
import { env, json, requireCronSecret, serviceClient } from "../_shared/http.ts";
import { programIdsFromEnv, type ProgramName } from "../_shared/programs.ts";
import { MultiRpc } from "../_shared/rpc.ts";

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  const db = serviceClient();
  const ids = programIdsFromEnv((k) => Deno.env.get(k));
  const rpc = new MultiRpc(env("SOLANA_RPC_URLS").split(",").map((s) => s.trim()).filter(Boolean), fetch);

  const store: IndexerStore = {
    async getCursor(programId) {
      const { data, error } = await db.rpc("get_indexer_cursor", { p_program: programId });
      if (error) throw error;
      return (data as string | null) ?? null;
    },
    async setCursor(programId, signature, slot) {
      const { error } = await db.rpc("set_indexer_cursor", { p_program: programId, p_signature: signature, p_slot: slot });
      if (error) throw error;
    },
    async ingest(p) {
      const { data, error } = await db.rpc("ingest_chain_event", { p });
      if (error) throw error;
      return data as "inserted" | "duplicate";
    },
    async hint(p) {
      const { error } = await db.rpc("set_state_hint", { p });
      if (error) throw error;
    },
  };

  const report: Record<string, unknown> = {};
  for (const program of ["marketplace", "escrow", "dispute"] as ProgramName[]) {
    try {
      report[program] = await syncProgram(rpc, ids, store, program);
    } catch (e) {
      report[program] = { error: (e as Error).message };
    }
  }
  try {
    report.hints = await hintRecent(rpc, ids, store);
  } catch (e) {
    report.hints = { error: (e as Error).message };
  }

  // Fire-and-forget: notify drains the outbox the projection just filled.
  fetch(`${env("SUPABASE_URL")}/functions/v1/notify`, {
    method: "POST",
    headers: { "x-cron-secret": env("CRON_SECRET") },
  }).catch(() => {});

  const failed = Object.values(report).some((r) => typeof r === "object" && r !== null && "error" in r);
  return json(report, failed ? 500 : 200);
});
