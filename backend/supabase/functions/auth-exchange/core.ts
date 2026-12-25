// Privy access token -> short-lived Supabase JWT. Pure WebCrypto (Deno and Node), no Deno globals,
// so the backend vitest suite runs it directly. See docs/architecture/backend.md section 4.

export const PRIVY_ISSUER = "privy.io";
export const SESSION_TTL_SECONDS = 3600;
export const CLOCK_SKEW_SECONDS = 30;
export const JWT_ISSUER = "blockassist-auth-exchange";
// uuid v5 namespace for profile ids: profile id = uuidv5(PROFILE_NAMESPACE, privy DID). Never change it:
// every profile row and every RLS check depends on the mapping staying stable.
export const PROFILE_NAMESPACE = "6f1c1d8e-2a4b-5c3d-9e8f-0a1b2c3d4e5f";

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error("not base64url");
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const buf = (u: Uint8Array): ArrayBuffer => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

// Privy dashboard "verification key": an SPKI PEM (P-256). Secrets often arrive with literal "\n".
export async function importPrivyVerificationKey(pem: string): Promise<CryptoKey> {
  const body = pem.replace(/\\n/g, "\n").replace(/-----(BEGIN|END) PUBLIC KEY-----/g, "").replace(/\s+/g, "");
  if (!body) throw new Error("empty verification key");
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("spki", buf(der), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
}

export type PrivyClaims = { sub: string; aud: string | string[]; iss: string; exp: number; iat?: number; nbf?: number; sid?: string };
export type VerifyResult = { ok: true; claims: PrivyClaims } | { ok: false; reason: string };

export async function verifyPrivyToken(token: string, key: CryptoKey, appId: string, nowSec: number): Promise<VerifyResult> {
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed token" };
  const [h, p, s] = parts;
  let header: { alg?: string; typ?: string };
  let claims: PrivyClaims;
  let sig: Uint8Array;
  try {
    header = JSON.parse(dec.decode(b64urlDecode(h)));
    claims = JSON.parse(dec.decode(b64urlDecode(p)));
    sig = b64urlDecode(s);
  } catch {
    return { ok: false, reason: "malformed token" };
  }
  // Pin the algorithm: never let the token choose (alg=none, HS256 with the public key as secret).
  if (header.alg !== "ES256") return { ok: false, reason: "unexpected alg" };
  if (sig.length !== 64) return { ok: false, reason: "bad signature" };
  const valid = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, buf(sig), buf(enc.encode(`${h}.${p}`)));
  if (!valid) return { ok: false, reason: "bad signature" };
  if (claims.iss !== PRIVY_ISSUER) return { ok: false, reason: "wrong issuer" };
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!appId || !auds.includes(appId)) return { ok: false, reason: "wrong audience" };
  if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SECONDS <= nowSec) return { ok: false, reason: "token expired" };
  if (typeof claims.nbf === "number" && claims.nbf - CLOCK_SKEW_SECONDS > nowSec) return { ok: false, reason: "token not yet valid" };
  if (typeof claims.iat === "number" && claims.iat - CLOCK_SKEW_SECONDS > nowSec) return { ok: false, reason: "token issued in the future" };
  if (typeof claims.sub !== "string" || !/^did:privy:[A-Za-z0-9]+$/.test(claims.sub)) return { ok: false, reason: "bad subject" };
  return { ok: true, claims };
}

function uuidBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error(`bad uuid ${uuid}`);
  return Uint8Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
}

// RFC 4122 version 5 (SHA-1, name-based).
export async function uuidV5(name: string, namespace: string = PROFILE_NAMESPACE): Promise<string> {
  const ns = uuidBytes(namespace);
  const nm = enc.encode(name);
  const input = new Uint8Array(ns.length + nm.length);
  input.set(ns);
  input.set(nm, ns.length);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-1", buf(input))).slice(0, 16);
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = Array.from(h, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

// HS256 JWT with the project's JWT secret: what PostgREST, Storage and Realtime accept as a user session.
export async function mintSupabaseJwt(
  secret: string,
  p: { profileId: string; privyDid: string; nowSec: number; ttlSeconds?: number },
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = p.nowSec + (p.ttlSeconds ?? SESSION_TTL_SECONDS);
  const header = b64urlEncode(enc.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = b64urlEncode(
    enc.encode(
      JSON.stringify({
        iss: JWT_ISSUER,
        aud: "authenticated",
        role: "authenticated",
        sub: p.profileId,
        privy_did: p.privyDid,
        iat: p.nowSec,
        exp: expiresAt,
      }),
    ),
  );
  const key = await crypto.subtle.importKey("raw", buf(enc.encode(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, buf(enc.encode(`${header}.${payload}`))));
  return { token: `${header}.${payload}.${b64urlEncode(sig)}`, expiresAt };
}

export type ProfileStore = {
  // Creates the profile if missing (id + privy_did). Returns whether the profile is deleted.
  ensureProfile(profileId: string, privyDid: string): Promise<{ deleted: boolean }>;
  // Fixed-window limiter; false = over the limit.
  allow(key: string): Promise<boolean>;
};

export type ExchangeDeps = {
  privyAppId: string;
  verificationKey: CryptoKey;
  jwtSecret: string;
  store: ProfileStore;
  nowSec: () => number;
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

//   POST, Authorization: Bearer <Privy access token>
//   -> 200 {access_token, token_type, expires_at, profile_id}
export async function handleExchange(req: Request, deps: ExchangeDeps): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token) return json({ error: "missing Privy access token" }, 401);
  const now = deps.nowSec();
  const v = await verifyPrivyToken(token, deps.verificationKey, deps.privyAppId, now);
  if (!v.ok) return json({ error: v.reason }, 401);
  const did = v.claims.sub;
  const profileId = await uuidV5(did);
  if (!(await deps.store.allow(`auth-exchange:${profileId}`))) return json({ error: "rate limited" }, 429);
  const { deleted } = await deps.store.ensureProfile(profileId, did);
  if (deleted) return json({ error: "account deleted" }, 403);
  const minted = await mintSupabaseJwt(deps.jwtSecret, { profileId, privyDid: did, nowSec: now });
  return json({ access_token: minted.token, token_type: "bearer", expires_at: minted.expiresAt, profile_id: profileId });
}
