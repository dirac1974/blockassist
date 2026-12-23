// DEVNET-001: read-only post-deploy check. For each program prints the loader state, last deploy
// slot, data length and upgrade authority; for each config PDA prints its contents. On any cluster but localnet it fails
// if rides, or anything at the reserved jury ID, is deployed (cluster-policy.ts). Never reads a key
// file, never signs, never sends.
//
// Usage (from scripts/devnet, after `npm ci` here and in sdk/):
//   npx tsx verify-deploy.ts [--rpc <URL>] [--programs escrow,marketplace,...] \
//     [--expect-upgrade <PK>] [--expect-admin <PK>] [--expect-mediator <PK>] [--expect-treasury <PK>] \
//     [--require-configs]
// Exit codes: 0 all checks pass, 1 a check failed, 2 bad arguments.

import type { PublicKey } from '@solana/web3.js';
import {
  DEVNET_USDC_MINT,
  IDL_PROGRAM_IDS,
  configPda,
  fetchCollateralConfig,
  fetchDisputeConfig,
  fetchEscrowConfig,
  fetchMarketplaceConfig,
  type ProgramIds,
} from '../../sdk/src/index.js';
import { LOCALNET_ONLY, RESERVED_IDS, isLocalRpc } from './cluster-policy.js';
import { web3 } from './web3.js';

const LOADER = new web3.PublicKey('BPFLoaderUpgradeab1e11111111111111111111111');
const ALL = Object.keys(IDL_PROGRAM_IDS) as (keyof ProgramIds)[];

let failures = 0;
const fail = (m: string): void => {
  failures++;
  console.log(`  FAIL  ${m}`);
};
const ok = (m: string): void => console.log(`  ok    ${m}`);
const info = (m: string): void => console.log(`        ${m}`);

function usage(msg: string): never {
  console.error(`error: ${msg}\nSee the usage block at the top of scripts/devnet/verify-deploy.ts.`);
  process.exit(2);
}

interface Args {
  rpc: string;
  programs: (keyof ProgramIds)[];
  expect: Partial<Record<'upgrade' | 'admin' | 'mediator' | 'treasury', PublicKey>>;
  requireConfigs: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { rpc: 'https://api.devnet.solana.com', programs: ALL.filter((p) => !LOCALNET_ONLY.includes(p)), expect: {}, requireConfigs: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = (): string => argv[++i] ?? usage(`${a} needs a value`);
    if (a === '--rpc') args.rpc = v();
    else if (a === '--require-configs') args.requireConfigs = true;
    else if (a === '--programs') {
      const list = v();
      if (list !== 'all') {
        args.programs = list.split(',').map((s) => s.trim()) as (keyof ProgramIds)[];
        for (const p of args.programs) if (!ALL.includes(p)) usage(`unknown program ${p}`);
      }
    } else if (/^--expect-(upgrade|admin|mediator|treasury)$/.test(a)) {
      const value = v();
      if (value === '') continue;
      try {
        args.expect[a.slice(9) as keyof Args['expect']] = new web3.PublicKey(value);
      } catch {
        usage(`${a}: not a base58 public key`);
      }
    } else usage(`unknown argument ${a}`);
  }
  return args;
}

function compare(label: string, actual: PublicKey, expected: PublicKey | undefined): void {
  info(`${label.padEnd(18)}${actual.toBase58()}`);
  if (!expected) return;
  if (actual.equals(expected)) ok(`${label} matches expected`);
  else fail(`${label} is ${actual.toBase58()}, expected ${expected.toBase58()}`);
}

async function checkProgram(conn: InstanceType<typeof web3.Connection>, name: string, id: PublicKey, args: Args): Promise<void> {
  console.log(`\n${name} program ${id.toBase58()}`);
  info(`explorer          https://explorer.solana.com/address/${id.toBase58()}?cluster=devnet`);
  const prog = await conn.getAccountInfo(id);
  if (!prog) return fail('program account not found');
  if (!prog.owner.equals(LOADER) || !prog.executable) return fail(`not an upgradeable program (owner ${prog.owner.toBase58()})`);
  if (prog.data.readUInt32LE(0) !== 2) return fail('unexpected loader state on the program account');
  const programData = new web3.PublicKey(prog.data.subarray(4, 36));
  const pd = await conn.getAccountInfo(programData);
  if (!pd || pd.data.readUInt32LE(0) !== 3) return fail(`programdata ${programData.toBase58()} missing or malformed`);
  info(`programdata       ${programData.toBase58()}`);
  info(`last deploy slot  ${pd.data.readBigUInt64LE(4)}`);
  info(`allocated bytes   ${pd.data.length - 45} (programdata ${pd.data.length} bytes, ${pd.lamports / 1e9} SOL rent)`);
  if (pd.data[12] === 0) return fail('immutable: no upgrade authority');
  compare('upgrade authority', new web3.PublicKey(pd.data.subarray(13, 45)), args.expect.upgrade);
}

async function checkAbsent(conn: InstanceType<typeof web3.Connection>, name: string, id: PublicKey): Promise<void> {
  console.log(`\n${name} ${id.toBase58()} (must not be deployed here)`);
  if (await conn.getAccountInfo(id)) fail('an account exists at this ID; ride disputes are not safe on this cluster');
  else ok('nothing deployed');
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const conn = new web3.Connection(args.rpc, 'confirmed');
  const ids = IDL_PROGRAM_IDS;
  console.log(`BlockAssist devnet deploy check — ${args.rpc} — ${new Date().toISOString()}`);
  for (const p of args.programs) await checkProgram(conn, p, ids[p], args);
  if (!isLocalRpc(args.rpc)) {
    for (const p of ALL.filter((x) => LOCALNET_ONLY.includes(x))) await checkAbsent(conn, `${p} program`, ids[p]);
    for (const [name, { id }] of Object.entries(RESERVED_IDS)) await checkAbsent(conn, `reserved ${name} ID`, new web3.PublicKey(id));
  }

  const mints: PublicKey[] = [];
  type AnyConfig = { usdcMint: PublicKey; admin?: PublicKey; mediator?: PublicKey; feeTreasury?: PublicKey };
  const configs: [keyof ProgramIds, () => Promise<AnyConfig | null>][] = [
    ['escrow', () => fetchEscrowConfig(conn, ids)],
    ['marketplace', () => fetchMarketplaceConfig(conn, ids)],
    ['collateral', () => fetchCollateralConfig(conn, ids)],
    ['dispute', () => fetchDisputeConfig(conn, ids)],
  ];
  for (const [name, fetch] of configs) {
    console.log(`\n${name} config ${configPda(ids[name]).toBase58()}`);
    const c = await fetch().catch((e: unknown) => {
      fail(`config unreadable: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    });
    if (c === undefined) continue;
    if (c === null) {
      if (args.requireConfigs) fail('not initialised');
      else info('not initialised');
      continue;
    }
    compare('usdc mint', c.usdcMint, DEVNET_USDC_MINT);
    mints.push(c.usdcMint);
    if (c.admin) compare('admin', c.admin, args.expect.admin);
    if (c.mediator) {
      compare('mediator', c.mediator, args.expect.mediator);
      if (c.admin && c.mediator.equals(c.admin)) fail('mediator equals admin');
    }
    if (c.feeTreasury) compare('fee treasury', c.feeTreasury, args.expect.treasury);
  }
  if (mints.length > 1 && !mints.every((m) => m.equals(mints[0]))) fail('configs pin different mints');
  console.log(`\n${failures === 0 ? 'PASS' : `FAIL (${failures})`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
