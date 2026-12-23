// Privy sign-in -> Supabase session. verify_jwt = false: the caller holds a Privy token, not a
// Supabase JWT; this function verifies it itself (core.ts).
import { env, serviceClient } from "../_shared/http.ts";
import { handleExchange, importPrivyVerificationKey, type ProfileStore } from "./core.ts";

const verificationKey = await importPrivyVerificationKey(env("PRIVY_VERIFICATION_KEY"));
const privyAppId = env("PRIVY_APP_ID");
// Custom secrets cannot start with SUPABASE_; set the project's JWT secret as AUTH_JWT_SECRET.
const jwtSecret = Deno.env.get("AUTH_JWT_SECRET") ?? env("SUPABASE_JWT_SECRET");

const db = serviceClient();
const store: ProfileStore = {
  async ensureProfile(profileId, privyDid) {
    const { data, error } = await db.from("profiles").select("deleted_at").eq("id", profileId).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return { deleted: data.deleted_at !== null };
    const ins = await db.from("profiles").insert({ id: profileId, privy_did: privyDid });
    // 23505: a concurrent exchange created it first.
    if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
    return { deleted: false };
  },
  async allow(key) {
    const { data, error } = await db.rpc("hit_rate_limit", { p_key: key, p_max: 60, p_window_seconds: 3600 });
    if (error) throw new Error(error.message);
    return data === true;
  },
};

Deno.serve(async (req) => {
  try {
    return await handleExchange(req, { privyAppId, verificationKey, jwtSecret, store, nowSec: () => Math.floor(Date.now() / 1000) });
  } catch (e) {
    console.error("auth-exchange", e);
    return new Response(JSON.stringify({ error: "internal error" }), { status: 500, headers: { "content-type": "application/json" } });
  }
});
