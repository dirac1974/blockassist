// BlockAssist ops: build (never sign) an admin instruction for a Squads vault transaction.
//
// Prints the program ID, account metas and instruction data of one admin call so
// it can be entered in the Squads app transaction builder (or the Squads CLI) as
// a vault transaction whose signer is the vault. It makes no network calls, reads
// no key file and produces no signature.
//
// Usage (from scripts/ops, after npm ci && npm run build):
//   node dist/build-admin-ix.js --program <DISPUTE_PROGRAM_ID> --admin <CURRENT_ADMIN_VAULT> \
//     --set-mediator <NEW_MEDIATOR>
//   node dist/build-admin-ix.js --program <DISPUTE_PROGRAM_ID> --admin <CURRENT_ADMIN_VAULT> \
//     --set-admin <NEW_ADMIN_VAULT>          (dispute or marketplace; single step, see SEC-F-002)
//   node dist/build-admin-ix.js --program <MARKETPLACE_PROGRAM_ID> --admin <CURRENT_ADMIN_VAULT> \
//     --set-fee-treasury <NEW_TREASURY_VAULT>
//
// Before proposing, check the output against the expected values with a second
// person, then after execution run verify-authorities.ts.

import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";

type Call = "set_mediator" | "set_admin" | "set_fee_treasury";
const FLAGS: Record<string, Call> = {
  "--set-mediator": "set_mediator",
  "--set-admin": "set_admin",
  "--set-fee-treasury": "set_fee_treasury",
};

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

function main(): void {
  const argv = process.argv.slice(2);
  let program: PublicKey | undefined;
  let admin: PublicKey | undefined;
  let call: Call | undefined;
  let target: PublicKey | undefined;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (flag === "--program") program = key(argv[++i], flag);
    else if (flag === "--admin") admin = key(argv[++i], flag);
    else if (FLAGS[flag]) {
      if (call) die("pass exactly one --set-* flag");
      call = FLAGS[flag];
      target = key(argv[++i], flag);
    } else die(`unknown argument ${flag}`);
  }
  if (!program || !admin || !call || !target) die("--program, --admin and one --set-* flag are required");
  if (target.equals(PublicKey.default)) die("the default key is rejected on-chain (InvalidKey)");
  if (call !== "set_mediator" && PublicKey.isOnCurve(target.toBytes()))
    console.warn(`warning: the new ${call.slice(4)} is an on-curve key (single-key wallet), not a multisig vault`);
  if (call === "set_admin" && target.equals(admin)) die("new admin equals current admin");

  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], program);
  const disc = createHash("sha256").update(`global:${call}`).digest().subarray(0, 8);
  const data = Buffer.concat([disc, target.toBuffer()]);

  console.log(`instruction       ${call}`);
  console.log(`program           ${program.toBase58()}`);
  console.log("accounts (in order):");
  console.log(`  0 admin         ${admin.toBase58()}  signer, read-only   (the Squads vault)`);
  console.log(`  1 config        ${config.toBase58()}  writable, not signer (PDA [b"config"])`);
  console.log(`data (hex)        ${data.toString("hex")}`);
  console.log(`  = discriminator sha256("global:${call}")[..8] ${disc.toString("hex")} + ${target.toBase58()}`);
  console.log("\nThe vault must currently be config.admin, or the instruction fails with Unauthorized.");
  if (call === "set_admin")
    console.log("set_admin is single-step: a wrong key here loses the admin role for good (SEC-F-002).");
}

main();
