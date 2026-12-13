import { describe, expect, it } from "vitest";
import { buildMessages, chunk, isExpoToken, notificationText, tokensToPrune } from "../supabase/functions/_shared/push.ts";

describe("push", () => {
  const tokens = new Map([["p1", ["ExponentPushToken[aaa]", "bogus"]], ["p2", ["ExpoPushToken[bbb]"]]]);
  it("builds one message per valid token, with no PII in the text", () => {
    const msgs = buildMessages([{ id: 1, profile_id: "p1", kind: "order.funded", order_id: "o1" }, { id: 2, profile_id: "p3", kind: "order.completed", order_id: null }], tokens);
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ to: "ExponentPushToken[aaa]", data: { outbox_id: 1, order_id: "o1", kind: "order.funded" } });
    expect(msgs[0].body).not.toMatch(/\$|\d{2,}/);
  });
  it("marks disputes high priority and has a fallback text", () => {
    expect(notificationText("order.disputed").priority).toBe("high");
    expect(notificationText("unknown.kind").title).toBe("BlockAssist");
  });
  it("validates tokens and chunks by 100", () => {
    expect(isExpoToken("ExponentPushToken[x-y_z]")).toBe(true);
    expect(isExpoToken("ExponentPushToken[]")).toBe(false);
    expect(chunk(Array.from({ length: 250 }, (_, i) => i)).map((c) => c.length)).toEqual([100, 100, 50]);
  });
  it("prunes tokens Expo reports as unregistered", () => {
    const msgs = buildMessages([{ id: 1, profile_id: "p1", kind: "x", order_id: null }, { id: 2, profile_id: "p2", kind: "x", order_id: null }], tokens);
    expect(tokensToPrune(msgs, [{ status: "ok", id: "t" }, { status: "error", details: { error: "DeviceNotRegistered" } }])).toEqual(["ExpoPushToken[bbb]"]);
  });
});
