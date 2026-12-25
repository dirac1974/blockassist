// BlockAssist ops: read-only authority verifier (SEC-002).
//
// Prints, for each program, its upgrade authority, and for each Config PDA the
// admin / pending admin / mediator / mint / fee treasury it holds and whether it is paused. Exits 1 if any authority is
// missing, differs from the expected value, or is a single-key wallet (an
// on-curve key) where a multisig vault (an off-curve PDA) is expected.
//
// It never signs, never reads a key file and never sends a transaction: it only
// calls getAccountInfo / getMultipleAccountsInfo on the RPC you give it.
//
// Usage (from scripts/ops):
//   npm ci
//   npm run build
//   node dist/verify-authorities.js \
//     --cluster devnet \
//     --escrow <ESCROW_PROGRAM_ID> --marketplace <MARKETPLACE_PROGRAM_ID> \
//     --collateral <COLLATERAL_PROGRAM_ID> --dispute <DISPUTE_PROGRAM_ID> \
//     --registry <REGISTRY_PROGRAM_ID> \
//     [--rides <RIDES_PROGRAM_ID>]                      (localnet only, docs/architecture/rides.md)
//     --expect-upgrade <UPGRADE_VAULT> \
//     --expect-admin <ADMIN_VAULT> \
//     --expect-mediator <MEDIATOR_VAULT_OR_KEY> \
//     --expect-treasury <TREASURY_VAULT> \
//     --expect-mint <USDC_MINT> \
//     [--squads <MULTISIG_ADDRESS>:<VAULT_INDEX>]...   (repeatable)
//     [--min-threshold 3] [--min-timelock-secs 86400]
//     [--allow-wallet mediator]                         (interim human mediator only)
//     [--allow-immutable]                               (programs with no upgrade authority pass)
//
//   --cluster accepts devnet | testnet | mainnet-beta | localnet | an http(s) RPC URL.
//   --expect-upgrade applies to every program; override per program with
//     --expect-upgrade-escrow, --expect-upgrade-marketplace, ... .
//   --expect-admin applies to every config; override per program with
//     --expect-escrow-admin, --expect-dispute-admin, ... .
//   A pending admin (propose_admin without accept_admin) fails unless it equals
//     --expect-pending-admin.
//   --squads: each listed Squads v4 multisig is decoded (threshold, time lock,
//     config authority, members) and its vault PDA derived. Every expected
//     authority that is not --allow-wallet must then equal one of those vaults.
//   Omitting an --expect-* flag reports the value without comparing it, but the
//   single-key-wallet check still applies (fail-closed).
//
// Exit codes: 0 all checks pass; 1 at least one check failed; 2 bad arguments.

import { clusterApiUrl, Connection, PublicKey } from "@solana/web3.js";
import { configLayout, discriminator, PROGRAMS, readKey, type ProgramName } from "./config-layout";

const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
// Squads v4 program ID. Verify against https://docs.squads.so before mainnet use.
const SQUADS_V4_PROGRAM = new PublicKey("SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf");
type ConfigProgram = Exclude<ProgramName, "registry">;
type AdminRole = `${ConfigProgram}-admin`;
type Role = "upgrade" | AdminRole | "mediator" | "treasury";
const ADMIN_ROLES: readonly AdminRole[] = ["escrow-admin", "marketplace-admin", "collateral-admin", "dispute-admin", "rides-admin"];
const ROLES: readonly Role[] = ["upgrade", ...ADMIN_ROLES, "mediator", "treasury"];

interface Args {
  cluster: string;
  programs: Partial<Record<ProgramName, PublicKey>>;
  expectUpgrade: Partial<Record<ProgramName, PublicKey>>;
  expect: Partial<Record<Exclude<Role, "upgrade">, PublicKey>>;
  expectMint?: PublicKey;
  expectPendingAdmin?: PublicKey;
  squads: { multisig: PublicKey; vaultIndex: number }[];
  minThreshold: number;
  minTimelockSecs: number;
  allowWallet: Set<Role>;
  allowImmutable: boolean;
}

interface SquadsInfo {
  multisig: PublicKey;
  vault: PublicKey;
  vaultIndex: number;
  threshold: number;
  timeLock: number;
  configAuthority: PublicKey;
  members: PublicKey[];
}

let failures = 0;
const fail = (msg: string): void => {
  failures++;
  console.log(`  FAIL  ${msg}`);
};
const ok = (msg: string): void => console.log(`  ok    ${msg}`);
const info = (msg: string): void => console.log(`        ${msg}`);

function usage(msg: string): never {
  console.error(`error: ${msg}\nSee the usage block at the top of scripts/ops/verify-authorities.ts.`);
  process.exit(2);
}

function pubkey(value: string | undefined, flag: string): PublicKey {
  if (!value) usage(`${flag} needs a value`);
  try {
    return new PublicKey(value);
  } catch {
    usage(`${flag}: not a base58 public key: ${value}`);
  }
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    cluster: "",
    programs: {},
    expectUpgrade: {},
    expect: {},
    squads: [],
    minThreshold: 2,
    minTimelockSecs: 0,
    allowWallet: new Set(),
    allowImmutable: false,
  };
  let defaultUpgrade: PublicKey | undefined;
  let defaultAdmin: PublicKey | undefined;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const next = (): string | undefined => argv[++i];
    const name = flag.replace(/^--/, "");
    if (flag === "--cluster") args.cluster = next() ?? usage("--cluster needs a value");
    else if ((PROGRAMS as readonly string[]).includes(name)) args.programs[name as ProgramName] = pubkey(next(), flag);
    else if (flag === "--expect-upgrade") defaultUpgrade = pubkey(next(), flag);
    else if (flag === "--expect-admin") defaultAdmin = pubkey(next(), flag);
    else if (flag === "--expect-pending-admin") args.expectPendingAdmin = pubkey(next(), flag);
    else if (name.startsWith("expect-upgrade-")) {
      const p = name.slice("expect-upgrade-".length);
      if (!(PROGRAMS as readonly string[]).includes(p)) usage(`unknown program in ${flag}`);
      args.expectUpgrade[p as ProgramName] = pubkey(next(), flag);
    } else if (flag === "--expect-mint") args.expectMint = pubkey(next(), flag);
    else if (name.startsWith("expect-") && (ROLES as readonly string[]).includes(name.slice(7)))
      args.expect[name.slice(7) as Exclude<Role, "upgrade">] = pubkey(next(), flag);
    else if (flag === "--squads") {
      const [ms, idx] = (next() ?? usage("--squads needs <multisig>:<index>")).split(":");
      const vaultIndex = Number(idx ?? "0");
      if (!Number.isInteger(vaultIndex) || vaultIndex < 0 || vaultIndex > 255) usage(`bad vault index in --squads ${ms}`);
      args.squads.push({ multisig: pubkey(ms, flag), vaultIndex });
    } else if (flag === "--min-threshold") args.minThreshold = Number(next());
    else if (flag === "--min-timelock-secs") args.minTimelockSecs = Number(next());
    else if (flag === "--allow-wallet") {
      const role = next() as Role;
      if (!ROLES.includes(role)) usage(`--allow-wallet takes one of ${ROLES.join(", ")}`);
      args.allowWallet.add(role);
    } else if (flag === "--allow-immutable") args.allowImmutable = true;
    else usage(`unknown argument ${flag}`);
  }
  if (!args.cluster) usage("--cluster is required");
  if (Object.keys(args.programs).length === 0 && args.squads.length === 0) usage("pass at least one program ID or --squads");
  if (!Number.isFinite(args.minThreshold) || !Number.isFinite(args.minTimelockSecs)) usage("bad number");
  for (const p of PROGRAMS) if (defaultUpgrade && !args.expectUpgrade[p]) args.expectUpgrade[p] = defaultUpgrade;
  for (const role of ADMIN_ROLES) if (defaultAdmin && !args.expect[role]) args.expect[role] = defaultAdmin;
  return args;
}

function rpcUrl(cluster: string): string {
  if (/^https?:\/\//.test(cluster)) return cluster;
  if (cluster === "localnet") return "http://127.0.0.1:8899";
  if (cluster === "devnet" || cluster === "testnet" || cluster === "mainnet-beta") return clusterApiUrl(cluster);
  usage(`unknown cluster ${cluster}`);
}

// A key on the ed25519 curve can have a private key (a wallet). Squads vaults
// and other PDAs are off-curve and can only sign through their program.
const isWallet = (key: PublicKey): boolean => PublicKey.isOnCurve(key.toBytes());

async function loadSquads(conn: Connection, args: Args): Promise<SquadsInfo[]> {
  const out: SquadsInfo[] = [];
  for (const { multisig, vaultIndex } of args.squads) {
    console.log(`\nSquads multisig ${multisig.toBase58()} (vault index ${vaultIndex})`);
    const acc = await conn.getAccountInfo(multisig);
    if (!acc) {
      fail("multisig account not found");
      continue;
    }
    if (!acc.owner.equals(SQUADS_V4_PROGRAM)) {
      fail(`owner ${acc.owner.toBase58()} is not the Squads v4 program`);
      continue;
    }
    const d = acc.data;
    if (!d.subarray(0, 8).equals(discriminator("account:Multisig"))) {
      fail("account is not a Squads v4 Multisig");
      continue;
    }
    // Squads v4 Multisig layout (verify against the deployed program version):
    // disc 8 | create_key 32 | config_authority 32 | threshold u16 | time_lock u32 |
    // transaction_index u64 | stale_transaction_index u64 | rent_collector Option<Pubkey> |
    // bump u8 | members Vec<{ key 32, permissions u8 }>
    let o = 8 + 32;
    const configAuthority = readKey(d, o);
    o += 32;
    const threshold = d.readUInt16LE(o);
    o += 2;
    const timeLock = d.readUInt32LE(o);
    o += 4 + 8 + 8;
    o += d[o] === 1 ? 33 : 1;
    o += 1;
    const count = d.readUInt32LE(o);
    o += 4;
    const members: PublicKey[] = [];
    for (let i = 0; i < count && o + 33 <= d.length; i++, o += 33) members.push(readKey(d, o));
    const [vault] = PublicKey.findProgramAddressSync(
      [Buffer.from("multisig"), multisig.toBuffer(), Buffer.from("vault"), Buffer.from([vaultIndex])],
      SQUADS_V4_PROGRAM,
    );
    info(`vault PDA         ${vault.toBase58()}`);
    info(`members           ${members.length}: ${members.map((m) => m.toBase58()).join(", ")}`);
    if (threshold >= args.minThreshold && threshold <= members.length)
      ok(`threshold ${threshold}-of-${members.length} (minimum ${args.minThreshold})`);
    else fail(`threshold ${threshold}-of-${members.length} below minimum ${args.minThreshold} or above member count`);
    if (timeLock >= args.minTimelockSecs) ok(`time lock ${timeLock}s (minimum ${args.minTimelockSecs}s)`);
    else fail(`time lock ${timeLock}s below minimum ${args.minTimelockSecs}s`);
    if (configAuthority.equals(PublicKey.default)) ok("autonomous (no config authority; member changes need a vote)");
    else fail(`config authority ${configAuthority.toBase58()} can change members/threshold without a vote`);
    out.push({ multisig, vault, vaultIndex, threshold, timeLock, configAuthority, members });
  }
  return out;
}

function checkAuthority(label: string, role: Role, actual: PublicKey, expected: PublicKey | undefined, args: Args, squads: SquadsInfo[]): void {
  info(`${label.padEnd(18)}${actual.toBase58()}`);
  if (actual.equals(PublicKey.default)) {
    fail(`${label}: unset (default key)`);
    return;
  }
  if (expected) {
    if (actual.equals(expected)) ok(`${label} matches expected`);
    else fail(`${label} is ${actual.toBase58()}, expected ${expected.toBase58()}`);
  }
  if (args.allowWallet.has(role)) {
    if (isWallet(actual)) info(`${label} is a single-key wallet (allowed by --allow-wallet ${role})`);
    return;
  }
  if (isWallet(actual)) {
    fail(`${label} is a single-key wallet (on-curve), not a multisig vault`);
    return;
  }
  ok(`${label} is off-curve (PDA)`);
  if (squads.length > 0) {
    const hit = squads.find((s) => s.vault.equals(actual));
    if (hit) ok(`${label} is vault ${hit.vaultIndex} of multisig ${hit.multisig.toBase58()}`);
    else fail(`${label} is not the vault of any --squads multisig`);
  }
}

async function checkProgram(conn: Connection, name: ProgramName, id: PublicKey, args: Args, squads: SquadsInfo[]): Promise<void> {
  console.log(`\n${name} program ${id.toBase58()}`);
  const prog = await conn.getAccountInfo(id);
  if (!prog) return fail("program account not found");
  if (!prog.owner.equals(UPGRADEABLE_LOADER)) return fail(`owner ${prog.owner.toBase58()} is not the upgradeable BPF loader`);
  if (!prog.executable) return fail("account is not executable");
  // UpgradeableLoaderState::Program { programdata_address }: u32 tag (2) | Pubkey
  if (prog.data.readUInt32LE(0) !== 2) return fail("program account has an unexpected loader state");
  const programData = readKey(prog.data, 4);
  const pd = await conn.getAccountInfo(programData);
  if (!pd) return fail(`programdata ${programData.toBase58()} not found`);
  // UpgradeableLoaderState::ProgramData { slot, upgrade_authority_address }: u32 tag (3) | u64 | Option<Pubkey>
  if (pd.data.readUInt32LE(0) !== 3) return fail("programdata has an unexpected loader state");
  info(`programdata       ${programData.toBase58()} (last deployed slot ${pd.data.readBigUInt64LE(4)})`);
  if (pd.data[12] === 0) {
    if (args.allowImmutable) ok("immutable (no upgrade authority), allowed by --allow-immutable");
    else fail("immutable (no upgrade authority); pass --allow-immutable if intended");
    return;
  }
  checkAuthority("upgrade authority", "upgrade", readKey(pd.data, 13), args.expectUpgrade[name], args, squads);
}

async function checkConfig(conn: Connection, name: ProgramName, id: PublicKey, args: Args, squads: SquadsInfo[]): Promise<PublicKey | undefined> {
  const layout = configLayout(name);
  if (!layout) return undefined;
  const [config] = PublicKey.findProgramAddressSync([Buffer.from("config")], id);
  console.log(`\n${name} ${layout.accountName} ${config.toBase58()}`);
  const acc = await conn.getAccountInfo(config);
  if (!acc) {
    fail("config not initialised (initialize_config not yet run)");
    return undefined;
  }
  if (!acc.owner.equals(id)) {
    fail(`owner ${acc.owner.toBase58()} is not the program`);
    return undefined;
  }
  const d = acc.data;
  if (!d.subarray(0, 8).equals(layout.discriminator)) {
    fail("account discriminator mismatch");
    return undefined;
  }
  const { keys } = layout;
  const adminRole = `${name as ConfigProgram}-admin` as const;
  checkAuthority("admin", adminRole, readKey(d, keys.admin), args.expect[adminRole], args, squads);
  const pending = readKey(d, keys.pending_admin);
  if (pending.equals(PublicKey.default)) ok("no admin transfer pending");
  else if (args.expectPendingAdmin?.equals(pending)) ok(`pending admin ${pending.toBase58()} matches expected`);
  else fail(`admin transfer pending to ${pending.toBase58()}`);
  if (keys.mediator) checkAuthority("mediator", "mediator", readKey(d, keys.mediator), args.expect.mediator, args, squads);
  if (keys.fee_treasury) checkAuthority("fee treasury", "treasury", readKey(d, keys.fee_treasury), args.expect.treasury, args, squads);
  info(`${"paused".padEnd(18)}${d[layout.pausedOffset] === 1 ? "yes" : "no"}`);
  const mint = readKey(d, keys.usdc_mint);
  info(`${"usdc mint".padEnd(18)}${mint.toBase58()}`);
  if (args.expectMint) {
    if (mint.equals(args.expectMint)) ok("usdc mint matches expected");
    else fail(`usdc mint ${mint.toBase58()}, expected ${args.expectMint.toBase58()}`);
  }
  return mint;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const url = rpcUrl(args.cluster);
  const conn = new Connection(url, "confirmed");
  console.log(`BlockAssist authority check — ${url} — ${new Date().toISOString()}`);
  const squads = await loadSquads(conn, args);
  const mints: PublicKey[] = [];
  for (const name of PROGRAMS) {
    const id = args.programs[name];
    if (!id) continue;
    await checkProgram(conn, name, id, args, squads);
    const mint = await checkConfig(conn, name, id, args, squads);
    if (mint) mints.push(mint);
  }
  if (mints.length > 1) {
    console.log("\ncross-program");
    if (mints.every((m) => m.equals(mints[0]))) ok(`all ${mints.length} configs pin the same mint`);
    else fail("configs pin different mints");
  }
  console.log(`\n${failures === 0 ? "PASS" : `FAIL (${failures} check${failures === 1 ? "" : "s"})`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
