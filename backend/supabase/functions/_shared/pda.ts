import { ed25519 } from "@noble/curves/ed25519.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { fromB58, toB58, utf8 } from "./codec.ts";

const PDA_MARKER = utf8("ProgramDerivedAddress");

export function isOnCurve(key: Uint8Array): boolean {
  try {
    ed25519.Point.fromBytes(key);
    return true;
  } catch {
    return false;
  }
}

export function findProgramAddress(seeds: Uint8Array[], programId: string): [string, number] {
  const program = fromB58(programId);
  for (let bump = 255; bump >= 0; bump--) {
    const parts = [...seeds, Uint8Array.of(bump), program, PDA_MARKER];
    const len = parts.reduce((n, p) => n + p.length, 0);
    const buf = new Uint8Array(len);
    let o = 0;
    for (const p of parts) {
      buf.set(p, o);
      o += p.length;
    }
    const hash = sha256(buf);
    if (!isOnCurve(hash)) return [toB58(hash), bump];
  }
  throw new Error("no viable bump");
}

export function escrowPda(orderId: Uint8Array, customer: string, escrowProgram: string): string {
  return findProgramAddress([utf8("escrow"), orderId, fromB58(customer)], escrowProgram)[0];
}

export function listingPda(listingId: Uint8Array, lister: string, marketplaceProgram: string): string {
  return findProgramAddress([utf8("listing"), listingId, fromB58(lister)], marketplaceProgram)[0];
}
