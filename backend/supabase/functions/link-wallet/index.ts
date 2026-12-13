// Binds a Solana wallet to the caller's profile after an ed25519 signMessage proof.
//   POST {action:"challenge", address}            -> {message, expires_at}
//   POST {action:"verify", address, signature}    -> {linked: true}
import { json, jwtSubject, serviceClient } from "../_shared/http.ts";
import {
  buildLinkMessage,
  isValidWalletAddress,
  LINK_TTL_SECONDS,
  type LinkChallenge,
  newNonce,
  verifyLinkSignature,
} from "../_shared/wallet-link.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const profileId = jwtSubject(req);
  if (!profileId) return json({ error: "unauthorized" }, 401);
  let body: { action?: string; address?: string; signature?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad json" }, 400);
  }
  const address = body.address ?? "";
  if (!isValidWalletAddress(address)) return json({ error: "invalid wallet address" }, 400);

  const db = serviceClient();
  const { data: allowed, error: rlErr } = await db.rpc("hit_rate_limit", { p_key: `link:${profileId}`, p_max: 10, p_window_seconds: 3600 });
  if (rlErr) return json({ error: rlErr.message }, 500);
  if (!allowed) return json({ error: "rate limited" }, 429);

  const { data: profile } = await db.from("profiles").select("id").eq("id", profileId).maybeSingle();
  if (!profile) return json({ error: "create your profile first" }, 409);
  const domain = Deno.env.get("LINK_DOMAIN") ?? "blockassist.app";

  if (body.action === "challenge") {
    const issuedAt = new Date();
    const c: LinkChallenge = { profileId, address, nonce: newNonce(), issuedAt, expiresAt: new Date(issuedAt.getTime() + LINK_TTL_SECONDS * 1000), domain };
    const { error } = await db.from("wallet_link_challenges").insert({
      profile_id: profileId, address, nonce: c.nonce, issued_at: c.issuedAt.toISOString(), expires_at: c.expiresAt.toISOString(),
    });
    if (error) return json({ error: error.message }, 500);
    return json({ message: buildLinkMessage(c), expires_at: c.expiresAt.toISOString() });
  }

  if (body.action === "verify") {
    const { data: ch, error } = await db.from("wallet_link_challenges")
      .select("id, nonce, issued_at, expires_at")
      .eq("profile_id", profileId).eq("address", address).is("used_at", null)
      .order("issued_at", { ascending: false }).limit(1).maybeSingle();
    if (error) return json({ error: error.message }, 500);
    if (!ch) return json({ error: "no open challenge" }, 400);
    const c: LinkChallenge = { profileId, address, nonce: ch.nonce, issuedAt: new Date(ch.issued_at), expiresAt: new Date(ch.expires_at), domain };
    const result = verifyLinkSignature(c, body.signature ?? "", new Date());
    // Single use, whether or not it verified.
    await db.from("wallet_link_challenges").update({ used_at: new Date().toISOString() }).eq("id", ch.id);
    if (!result.ok) return json({ error: result.reason }, 400);

    const { data: existing } = await db.from("wallets").select("profile_id").eq("address", address).maybeSingle();
    if (existing && existing.profile_id !== profileId) return json({ error: "wallet linked to another account" }, 409);
    if (!existing) {
      const { error: insErr } = await db.from("wallets").insert({ address, profile_id: profileId });
      if (insErr) return json({ error: insErr.message }, 500);
    }
    return json({ linked: true, address });
  }

  return json({ error: "unknown action" }, 400);
});
