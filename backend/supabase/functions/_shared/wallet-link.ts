import { ed25519 } from "@noble/curves/ed25519.js";
import { fromB58, utf8 } from "./codec.ts";
import { isOnCurve } from "./pda.ts";

export const LINK_TTL_SECONDS = 300;

export interface LinkChallenge {
  profileId: string;
  address: string;
  nonce: string;
  issuedAt: Date;
  expiresAt: Date;
  domain: string;
}

// Plain-text message the wallet signs (signMessage). Binds wallet, profile, nonce and expiry so a
// signature cannot be replayed for another profile, another wallet or after expiry.
export function buildLinkMessage(c: LinkChallenge): string {
  return [
    `${c.domain} wants you to link this Solana wallet to your BlockAssist account.`,
    "",
    `Profile: ${c.profileId}`,
    `Wallet: ${c.address}`,
    `Nonce: ${c.nonce}`,
    `Issued At: ${c.issuedAt.toISOString()}`,
    `Expires At: ${c.expiresAt.toISOString()}`,
  ].join("\n");
}

export function isValidWalletAddress(address: string): boolean {
  try {
    const b = fromB58(address);
    return b.length === 32 && isOnCurve(b);
  } catch {
    return false;
  }
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export function verifyLinkSignature(c: LinkChallenge, signatureB58: string, now: Date): VerifyResult {
  if (!isValidWalletAddress(c.address)) return { ok: false, reason: "invalid wallet address" };
  if (now.getTime() > c.expiresAt.getTime()) return { ok: false, reason: "challenge expired" };
  let sig: Uint8Array;
  try {
    sig = fromB58(signatureB58);
  } catch {
    return { ok: false, reason: "signature not base58" };
  }
  if (sig.length !== 64) return { ok: false, reason: "signature must be 64 bytes" };
  const ok = ed25519.verify(sig, utf8(buildLinkMessage(c)), fromB58(c.address));
  return ok ? { ok: true } : { ok: false, reason: "signature does not match" };
}

export function newNonce(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
