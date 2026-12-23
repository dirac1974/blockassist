// Account deletions and evidence file clean-up (docs/architecture/backend.md section 10). Called
// hourly by pg_cron through public.invoke_retention(), with header x-cron-secret.
import { json, requireCronSecret, serviceClient } from "../_shared/http.ts";
import { runRetention } from "../_shared/retention.ts";

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  const db = serviceClient();
  try {
    const report = await runRetention({
      async processDeletions() {
        const { data, error } = await db.rpc("process_pending_deletions");
        if (error) throw error;
        return data as { failed: number; pending: number };
      },
      async orphanFiles(limit) {
        const { data, error } = await db.rpc("orphan_evidence", { p_limit: limit });
        if (error) throw error;
        return data as string[];
      },
      async removeFiles(paths) {
        const { error } = await db.storage.from("evidence").remove(paths);
        if (error) throw error;
      },
    });
    return json(report, report.failed > 0 ? 500 : 200);
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
