// Expo push. Text carries no PII, amounts or addresses: lock-screen safe.
export interface OutboxRow {
  id: number;
  profile_id: string;
  kind: string;
  order_id: string | null;
}

export interface ExpoMessage {
  to: string;
  title: string;
  body: string;
  data: { outbox_id: number; order_id: string | null; kind: string };
  sound: "default";
  priority: "high" | "default";
}

const TEXT: Record<string, { title: string; body: string; priority?: "high" }> = {
  "order.funded": { title: "New order", body: "A customer funded an order for your listing." },
  "order.in_progress": { title: "Order accepted", body: "Your assistant accepted the order." },
  "order.awaiting_acceptance": { title: "Delivery marked", body: "Your order was marked delivered. Please review it." },
  "order.completed": { title: "Order complete", body: "The order is complete and payment was released." },
  "order.disputed": { title: "Order disputed", body: "An order you are part of is in dispute.", priority: "high" },
  "order.refunded": { title: "Order refunded", body: "The order was refunded to the customer." },
  "order.cancelled": { title: "Order cancelled", body: "The order was cancelled." },
  "dispute.opened": { title: "Dispute case opened", body: "A dispute case was opened. Submit evidence before the deadline.", priority: "high" },
  "dispute.ruled": { title: "Dispute decided", body: "The mediator ruled on your dispute." },
  "message.new": { title: "New message", body: "You have a new message about an order." },
};

export function notificationText(kind: string): { title: string; body: string; priority: "high" | "default" } {
  const t = TEXT[kind] ?? { title: "BlockAssist", body: "You have an update." };
  return { title: t.title, body: t.body, priority: t.priority ?? "default" };
}

export function isExpoToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/.test(token);
}

export function buildMessages(rows: OutboxRow[], tokensByProfile: Map<string, string[]>): ExpoMessage[] {
  const out: ExpoMessage[] = [];
  for (const row of rows) {
    const text = notificationText(row.kind);
    for (const to of tokensByProfile.get(row.profile_id) ?? []) {
      if (!isExpoToken(to)) continue;
      out.push({ to, title: text.title, body: text.body, priority: text.priority, sound: "default", data: { outbox_id: row.id, order_id: row.order_id, kind: row.kind } });
    }
  }
  return out;
}

export function chunk<T>(items: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export interface ExpoTicket {
  status: "ok" | "error";
  id?: string;
  details?: { error?: string };
}

export function tokensToPrune(messages: ExpoMessage[], tickets: ExpoTicket[]): string[] {
  const dead = new Set<string>();
  tickets.forEach((t, i) => {
    if (t.status === "error" && t.details?.error === "DeviceNotRegistered" && messages[i]) dead.add(messages[i].to);
  });
  return [...dead];
}
