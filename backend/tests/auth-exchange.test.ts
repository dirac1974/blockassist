import { describe, expect, it, vi } from "vitest";
import {
  b64urlDecode,
  b64urlEncode,
  handleExchange,
  importPrivyVerificationKey,
  type ProfileStore,
  uuidV5,
  verifyPrivyToken,
} from "../supabase/functions/auth-exchange/core.ts";

const APP_ID = "test-privy-app-id";
const SECRET = "super-secret-jwt-token-with-at-least-32-characters-long";
const NOW = 1_800_000_000;
const DID = "did:privy:cm0abc123def456";
const enc = new TextEncoder();

async function keyPair(): Promise<{ priv: CryptoKey; pem: string }> {
  const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey));
  const b64 = Buffer.from(spki).toString("base64").replace(/(.{64})/g, "$1\n");
  return { priv: kp.privateKey, pem: `-----BEGIN PUBLIC KEY-----\n${b64}\n-----END PUBLIC KEY-----` };
}

async function privyToken(priv: CryptoKey, claims: Record<string, unknown>, header: Record<string, unknown> = { alg: "ES256", typ: "JWT" }) {
  const h = b64urlEncode(enc.encode(JSON.stringify(header)));
  const p = b64urlEncode(enc.encode(JSON.stringify(claims)));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, enc.encode(`${h}.${p}`)));
  return `${h}.${p}.${b64urlEncode(sig)}`;
}

const goodClaims = (over: Record<string, unknown> = {}) => ({
  sid: "sess-1",
  iss: "privy.io",
  iat: NOW - 10,
  aud: APP_ID,
  sub: DID,
  exp: NOW + 3600,
  ...over,
});

function store(opts: { deleted?: boolean; allow?: boolean } = {}): ProfileStore & { ensureProfile: ReturnType<typeof vi.fn> } {
  return {
    ensureProfile: vi.fn(async () => ({ deleted: opts.deleted ?? false })),
    allow: vi.fn(async () => opts.allow ?? true),
  };
}

const call = (token: string | null, s: ProfileStore, verificationKey: CryptoKey, method = "POST") =>
  handleExchange(
    new Request("http://localhost/functions/v1/auth-exchange", { method, headers: token ? { authorization: `Bearer ${token}` } : {} }),
    { privyAppId: APP_ID, verificationKey, jwtSecret: SECRET, store: s, nowSec: () => NOW },
  );

async function verifyHs256(token: string): Promise<Record<string, unknown>> {
  const [h, p, s] = token.split(".");
  const key = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  expect(await crypto.subtle.verify("HMAC", key, b64urlDecode(s) as BufferSource, enc.encode(`${h}.${p}`))).toBe(true);
  expect(JSON.parse(new TextDecoder().decode(b64urlDecode(h)))).toEqual({ alg: "HS256", typ: "JWT" });
  return JSON.parse(new TextDecoder().decode(b64urlDecode(p)));
}

describe("auth-exchange", async () => {
  const { priv, pem } = await keyPair();
  const key = await importPrivyVerificationKey(pem);

  it("exchanges a valid Privy token for a 1 h Supabase JWT and creates the profile", async () => {
    const s = store();
    const res = await call(await privyToken(priv, goodClaims()), s, key);
    expect(res.status).toBe(200);
    const body = await res.json();
    const profileId = await uuidV5(DID);
    expect(body).toMatchObject({ token_type: "bearer", expires_at: NOW + 3600, profile_id: profileId });
    const claims = await verifyHs256(body.access_token);
    expect(claims).toMatchObject({ sub: profileId, role: "authenticated", aud: "authenticated", privy_did: DID, iat: NOW, exp: NOW + 3600 });
    expect(s.ensureProfile).toHaveBeenCalledWith(profileId, DID);
  });

  it("maps a DID to a stable RFC 4122 v5 uuid", async () => {
    const a = await uuidV5(DID);
    expect(a).toBe(await uuidV5(DID));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(await uuidV5("did:privy:other"));
    // RFC 4122 appendix vector: v5(DNS namespace, "www.example.com")
    expect(await uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });

  it("accepts the key with literal \\n escapes (how secrets are often pasted)", async () => {
    const k2 = await importPrivyVerificationKey(pem.replace(/\n/g, "\\n"));
    expect((await verifyPrivyToken(await privyToken(priv, goodClaims()), k2, APP_ID, NOW)).ok).toBe(true);
  });

  it("rejects an expired token", async () => {
    const res = await call(await privyToken(priv, goodClaims({ exp: NOW - 31 })), store(), key);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "token expired" });
  });

  it("rejects a token for another Privy app (wrong aud)", async () => {
    const s = store();
    const res = await call(await privyToken(priv, goodClaims({ aud: "someone-elses-app" })), s, key);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "wrong audience" });
    expect(s.ensureProfile).not.toHaveBeenCalled();
  });

  it("rejects a wrong issuer, a bad subject and a future iat", async () => {
    for (const [over, reason] of [
      [{ iss: "evil.example" }, "wrong issuer"],
      [{ sub: "did:web:x" }, "bad subject"],
      [{ iat: NOW + 600 }, "token issued in the future"],
      [{ nbf: NOW + 600 }, "token not yet valid"],
    ] as const) {
      const res = await call(await privyToken(priv, goodClaims(over)), store(), key);
      expect(res.status).toBe(401);
      expect((await res.json()).error).toBe(reason);
    }
  });

  it("rejects a token signed by another key", async () => {
    const other = await keyPair();
    const res = await call(await privyToken(other.priv, goodClaims()), store(), key);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "bad signature" });
  });

  it("rejects alg=none / HS256 and tampered payloads", async () => {
    const good = await privyToken(priv, goodClaims());
    const [h, , s] = good.split(".");
    const forged = b64urlEncode(enc.encode(JSON.stringify(goodClaims({ sub: "did:privy:attacker" }))));
    expect((await (await call(`${h}.${forged}.${s}`, store(), key)).json()).error).toBe("bad signature");
    const none = `${b64urlEncode(enc.encode(JSON.stringify({ alg: "none" })))}.${forged}.`;
    expect((await (await call(none, store(), key)).json()).error).toBe("unexpected alg");
    const hs = await privyToken(priv, goodClaims(), { alg: "HS256" });
    expect((await (await call(hs, store(), key)).json()).error).toBe("unexpected alg");
    expect((await (await call("not.a.jwt!", store(), key)).json()).error).toBe("malformed token");
  });

  it("requires a bearer token and POST", async () => {
    expect((await call(null, store(), key)).status).toBe(401);
    expect((await call(await privyToken(priv, goodClaims()), store(), key, "GET")).status).toBe(405);
  });

  it("refuses deleted accounts and rate-limited callers", async () => {
    const t = await privyToken(priv, goodClaims());
    expect((await call(t, store({ deleted: true }), key)).status).toBe(403);
    expect((await call(t, store({ allow: false }), key)).status).toBe(429);
  });
});
