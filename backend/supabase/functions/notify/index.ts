// Drains public.notification_outbox to Expo push. Text carries no PII (see _shared/push.ts).
import { buildMessages, chunk, type ExpoTicket, type OutboxRow, tokensToPrune } from "../_shared/push.ts";
import { json, requireCronSecret, serviceClient } from "../_shared/http.ts";

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  const denied = requireCronSecret(req);
  if (denied) return denied;
  const db = serviceClient();

  const { data: rows, error } = await db
    .from("notification_outbox")
    .select("id, profile_id, kind, order_id:order_uuid, attempts")
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(500);
  if (error) return json({ error: error.message }, 500);
  if (!rows?.length) return json({ sent: 0 });

  const profileIds = [...new Set(rows.map((r) => r.profile_id as string))];
  const { data: tokens, error: tErr } = await db.from("push_tokens").select("token, profile_id").in("profile_id", profileIds);
  if (tErr) return json({ error: tErr.message }, 500);
  const byProfile = new Map<string, string[]>();
  for (const t of tokens ?? []) byProfile.set(t.profile_id, [...(byProfile.get(t.profile_id) ?? []), t.token]);

  const messages = buildMessages(rows as OutboxRow[], byProfile);
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  const accessToken = Deno.env.get("EXPO_ACCESS_TOKEN");
  if (accessToken) headers.authorization = `Bearer ${accessToken}`;

  const failedOutbox = new Set<number>();
  const prune: string[] = [];
  for (const batch of chunk(messages)) {
    try {
      const res = await fetch(EXPO_URL, { method: "POST", headers, body: JSON.stringify(batch) });
      if (!res.ok) throw new Error(`expo http ${res.status}`);
      const { data: tickets } = (await res.json()) as { data: ExpoTicket[] };
      prune.push(...tokensToPrune(batch, tickets));
      tickets.forEach((t, i) => {
        if (t.status === "error" && t.details?.error !== "DeviceNotRegistered") failedOutbox.add(batch[i].data.outbox_id);
      });
    } catch {
      batch.forEach((m) => failedOutbox.add(m.data.outbox_id));
    }
  }

  if (prune.length) await db.from("push_tokens").delete().in("token", prune);
  const now = new Date().toISOString();
  for (const r of rows) {
    const failed = failedOutbox.has(r.id as number);
    const attempts = (r.attempts as number) + 1;
    await db.from("notification_outbox").update({
      attempts,
      status: failed ? (attempts >= MAX_ATTEMPTS ? "failed" : "pending") : "sent",
      sent_at: failed ? null : now,
      last_error: failed ? "push send failed" : null,
    }).eq("id", r.id);
  }
  return json({ rows: rows.length, messages: messages.length, failed: failedOutbox.size, pruned: prune.length });
});
