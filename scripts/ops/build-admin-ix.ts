// BlockAssist ops: build (never sign) an admin instruction for a Squads vault transaction.
//
// Prints the program ID, account metas and instruction data of one admin call so
// it can be entered in the Squads app transaction builder (or the Squads CLI) as
// a vault transaction whose signer is the vault. It makes no network calls, reads
// no key file and produces no signature.
//
// Usage (from scripts/ops, after npm ci && npm run build):
//   node dist/build-admin-ix.js --program <PROGRAM_ID> --admin <CURRENT_ADMIN_VAULT> <call>
// where <call> is exactly one of
//   --propose-admin <NEW_ADMIN_VAULT>       escrow, marketplace, collateral, dispute, rides
//   --set-paused true|false                 the same programs
//   --set-mediator <NEW_MEDIATOR>           dispute
//   --set-fee-treasury <NEW_TREASURY_VAULT> marketplace
// The transfer takes effect only when the proposed vault accepts, signing as itself:
//   node dist/build-admin-ix.js --program <PROGRAM_ID> --admin <NEW_ADMIN_VAULT> --accept-admin
//
// Before proposing, check the output against the expected values with a second
// person, then after execution run verify-authorities.ts.

import { PublicKey } from "@solana/web3.js";
import { discriminator } from "./config-layout";

export type AdminCall =
  | { name: "propose_admin" | "set_mediator" | "set_fee_treasury"; key: PublicKey }
  | { name: "set_paused"; paused: boolean }
  | { name: "accept_admin" };

export interface AdminAccount {
  name: string;
  key: PublicKey;
  signer: boolean;
  writable: boolean;
}

export function buildAdminIx(program: PublicKey, signer: PublicKey, call: AdminCall): { accounts: AdminAccount[]; data: Buffer } {
  const pda = (seed: string): PublicKey => PublicKey.findProgramAddressSync([Buffer.from(seed)], program)[0];
  const arg = "key" in call ? call.key.toBuffer() : "paused" in call ? Buffer.from([call.paused ? 1 : 0]) : Buffer.alloc(0);
  return {
    accounts: [
      { name: call.name === "accept_admin" ? "new_admin" : "admin", key: signer, signer: true, writable: false },
      { name: "config", key: pda("config"), signer: false, writable: true },
      // Anchor's emit_cpi! needs these two on every admin call.
      { name: "event_authority", key: pda("__event_authority"), signer: false, writable: false },
      { name: "program", key: program, signer: false, writable: false },
    ],
    data: Buffer.concat([discriminator(`global:${call.name}`), arg]),
  };
}

function die(msg: string): never {
  console.error(`error: ${msg}\nSee the usage block at the top of scripts/ops/build-admin-ix.ts.`);
  process.exit(2);
}

function key(value: string | undefined, flag: string): PublicKey {
  if (!value) die(`${flag} needs a value`);
  try {
    return new PublicKey(value);
  } catch {
    die(`${flag}: not a base58 public key: ${value}`);
  }
}

function parseArgs(argv: string[]): { program: PublicKey; admin: PublicKey; call: AdminCall } {
  let program: PublicKey | undefined;
  let admin: PublicKey | undefined;
  let call: AdminCall | undefined;
  const choose = (next: AdminCall): void => {
    if (call) die("pass exactly one call");
    call = next;
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--program") program = key(argv[++i], flag);
    else if (flag === "--admin") admin = key(argv[++i], flag);
    else if (flag === "--propose-admin") choose({ name: "propose_admin", key: key(argv[++i], flag) });
    else if (flag === "--set-mediator") choose({ name: "set_mediator", key: key(argv[++i], flag) });
    else if (flag === "--set-fee-treasury") choose({ name: "set_fee_treasury", key: key(argv[++i], flag) });
    else if (flag === "--accept-admin") choose({ name: "accept_admin" });
    else if (flag === "--set-paused") {
      const value = argv[++i];
      if (value !== "true" && value !== "false") die("--set-paused takes true or false");
      choose({ name: "set_paused", paused: value === "true" });
    } else die(`unknown argument ${flag}`);
  }
  if (!program || !admin || !call) die("--program, --admin and one call are required");
  return { program, admin, call };
}

function main(): void {
  const { program, admin, call } = parseArgs(process.argv.slice(2));
  if ("key" in call) {
    if (call.key.equals(PublicKey.default)) die("the default key is rejected on-chain (InvalidKey)");
    if (call.name !== "set_mediator" && PublicKey.isOnCurve(call.key.toBytes()))
      console.warn("warning: the new key is on-curve (a single-key wallet), not a multisig vault");
    if (call.name === "propose_admin" && call.key.equals(admin)) die("new admin equals current admin");
  }
  const { accounts, data } = buildAdminIx(program, admin, call);
  console.log(`instruction       ${call.name}`);
  console.log(`program           ${program.toBase58()}`);
  console.log("accounts (in order):");
  accounts.forEach((a, i) =>
    console.log(`  ${i} ${a.name.padEnd(16)}${a.key.toBase58()}  ${a.signer ? "signer" : "not signer"}, ${a.writable ? "writable" : "read-only"}`),
  );
  console.log(`data (hex)        ${data.toString("hex")}`);
  console.log(`  = discriminator sha256("global:${call.name}")[..8] ${data.subarray(0, 8).toString("hex")} + argument ${data.subarray(8).toString("hex") || "(none)"}`);
  if (call.name === "accept_admin") console.log("\nThe signer must be config.pending_admin, or the instruction fails.");
  else console.log("\nThe signer must be config.admin, or the instruction fails.");
}

if (require.main === module) main();
