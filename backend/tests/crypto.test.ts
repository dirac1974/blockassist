import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { base58 } from "@scure/base";
import { eventAuthorityPda, findProgramAddress } from "../supabase/functions/_shared/pda.ts";
import { DEFAULT_PROGRAM_IDS as IDS } from "../supabase/functions/_shared/programs.ts";
import { buildLinkMessage, isValidWalletAddress, type LinkChallenge, verifyLinkSignature } from "../supabase/functions/_shared/wallet-link.ts";
import { manifestHash } from "../supabase/functions/_shared/evidence.ts";

describe("PDA derivation matches @solana/web3.js", () => {
  it("for multi-seed addresses and event authorities", () => {
    for (let i = 0; i < 20; i++) {
      const id = Buffer.from(Keypair.generate().publicKey.toBytes());
      const owner = Keypair.generate().publicKey;
      const seeds = [Buffer.from("escrow"), id, owner.toBuffer()];
      const [pda, bump] = PublicKey.findProgramAddressSync(seeds, new PublicKey(IDS.escrow));
      expect(findProgramAddress(seeds, IDS.escrow)).toEqual([pda.toBase58(), bump]);
    }
    for (const id of Object.values(IDS)) {
      const [pda] = PublicKey.findProgramAddressSync([Buffer.from("__event_authority")], new PublicKey(id));
      expect(eventAuthorityPda(id)).toBe(pda.toBase58());
      expect(eventAuthorityPda(id)).toBe(pda.toBase58()); // cached
    }
  });
});

describe("wallet link", () => {
  const secret = ed25519.utils.randomSecretKey();
  const address = base58.encode(ed25519.getPublicKey(secret));
  const now = new Date("2026-12-13T12:00:00Z");
  const c: LinkChallenge = {
    profileId: "00000000-0000-4000-8000-00000000000a",
    address,
    nonce: "0123456789abcdef0123456789abcdef",
    issuedAt: now,
    expiresAt: new Date(now.getTime() + 300_000),
    domain: "blockassist.app",
  };
  const sign = (ch: LinkChallenge) => base58.encode(ed25519.sign(new TextEncoder().encode(buildLinkMessage(ch)), secret));

  it("accepts a signature over the exact challenge", () => {
    expect(verifyLinkSignature(c, sign(c), now)).toEqual({ ok: true });
  });
  it("rejects a signature made for another profile (replay)", () => {
    expect(verifyLinkSignature(c, sign({ ...c, profileId: "00000000-0000-4000-8000-00000000000c" }), now).ok).toBe(false);
  });
  it("rejects a signature made for another nonce", () => {
    expect(verifyLinkSignature(c, sign({ ...c, nonce: "ff".repeat(16) }), now).ok).toBe(false);
  });
  it("rejects after expiry", () => {
    expect(verifyLinkSignature(c, sign(c), new Date(now.getTime() + 301_000))).toEqual({ ok: false, reason: "challenge expired" });
  });
  it("rejects another wallet's signature", () => {
    const other = ed25519.utils.randomSecretKey();
    const sig = base58.encode(ed25519.sign(new TextEncoder().encode(buildLinkMessage(c)), other));
    expect(verifyLinkSignature(c, sig, now).ok).toBe(false);
  });
  it("rejects malformed input", () => {
    expect(verifyLinkSignature(c, "notbase58!!", now).ok).toBe(false);
    expect(verifyLinkSignature(c, base58.encode(new Uint8Array(10)), now).ok).toBe(false);
  });
  it("treats PDAs (off-curve) as invalid wallets", () => {
    expect(isValidWalletAddress(address)).toBe(true);
    expect(isValidWalletAddress(eventAuthorityPda(IDS.escrow))).toBe(false);
    expect(isValidWalletAddress("abc")).toBe(false);
  });
});

describe("evidence manifest hash", () => {
  const a = "a".repeat(64);
  const b = "B".repeat(64);
  it("is order- and case-independent and de-duplicated", () => {
    expect(manifestHash([a, b])).toBe(manifestHash([b.toLowerCase(), a, a]));
    expect(manifestHash([a])).not.toBe(manifestHash([a, b]));
    expect(manifestHash([a])).toMatch(/^[0-9a-f]{64}$/);
  });
  it("rejects bad input", () => {
    expect(() => manifestHash([])).toThrow();
    expect(() => manifestHash(["xyz"])).toThrow();
  });
});
