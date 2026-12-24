// DEVNET-001: initialise the escrow, marketplace, collateral and dispute configs on devnet with the
// SDK builders. initialize_config must be signed by each program's current upgrade authority (the
// deployer). The deployer only signs and pays: it is never admin, mediator or fee treasury.
// Configs that already exist are left alone and printed. Registry has no config; rides and jury are localnet-only
// (cluster-policy.ts) and are not initialised here.
//
// Usage (from scripts/devnet, after `npm ci` here and in sdk/):
//   npx tsx init-configs.ts --keypair <DEPLOYER_KEYPAIR_FILE> --admin <PK> --mediator <PK> \
//     --fee-treasury <PK> [--rpc <URL>] [--ids program-ids.devnet.json] [--dry-run]
// Exit codes: 0 ok, 1 failed, 2 bad arguments.

import { existsSync, readFileSync } from 'node:fs';
import type { Keypair, PublicKey, TransactionInstruction } from '@solana/web3.js';
import {
  BlockAssistClient,
  DEVNET_USDC_MINT,
  clusterConfig,
  collateralInitializeConfigIx,
  disputeInitializeConfigIx,
  escrowInitializeConfigIx,
  fetchCollateralConfig,
  fetchDisputeConfig,
  fetchEscrowConfig,
  fetchMarketplaceConfig,
  marketplaceInitializeConfigIx,
  type ProgramIds,
} from '../../sdk/src/index.js';
import { web3 } from './web3.js';

const CONFIG_PROGRAMS = ['escrow', 'marketplace', 'collateral', 'dispute'] as const;

interface Args {
  keypair: string;
  admin: PublicKey;
  mediator: PublicKey;
  feeTreasury: PublicKey;
  rpc: string;
  idsFile?: string;
  dryRun: boolean;
}

function usage(msg: string): never {
  console.error(`error: ${msg}\nSee the usage block at the top of scripts/devnet/init-configs.ts.`);
  process.exit(2);
}

function pubkey(v: string | undefined, flag: string): PublicKey {
  if (!v) usage(`${flag} is required`);
  try {
    return new web3.PublicKey(v);
  } catch {
    usage(`${flag}: not a base58 public key: ${v}`);
  }
}

function parseArgs(argv: string[]): Args {
  const raw: Record<string, string> = {};
  let dryRun = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') dryRun = true;
    else if (['--keypair', '--admin', '--mediator', '--fee-treasury', '--rpc', '--ids'].includes(a)) {
      const v = argv[++i];
      if (v === undefined) usage(`${a} needs a value`);
      raw[a] = v;
    } else usage(`unknown argument ${a}`);
  }
  if (!raw['--keypair']) usage('--keypair is required');
  return {
    keypair: raw['--keypair'],
    admin: pubkey(raw['--admin'], '--admin'),
    mediator: pubkey(raw['--mediator'], '--mediator'),
    feeTreasury: pubkey(raw['--fee-treasury'], '--fee-treasury'),
    rpc: raw['--rpc'] ?? 'https://api.devnet.solana.com',
    idsFile: raw['--ids'],
    dryRun,
  };
}

function loadKeypair(path: string): Keypair {
  if (!existsSync(path)) usage(`keypair file not found: ${path}`);
  let bytes: unknown;
  try {
    bytes = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    usage('keypair file is not JSON (expected the solana-keygen 64-number array)');
  }
  if (!Array.isArray(bytes) || bytes.length !== 64 || !bytes.every((b) => Number.isInteger(b) && b >= 0 && b <= 255))
    usage('keypair file is not a 64-byte solana-keygen array');
  return web3.Keypair.fromSecretKey(Uint8Array.from(bytes as number[]));
}

export function roleProblems(deployer: PublicKey, admin: PublicKey, mediator: PublicKey, feeTreasury: PublicKey): string[] {
  const out: string[] = [];
  if (mediator.equals(admin)) out.push('mediator must differ from admin (key-management.md §2: admin != mediator)');
  for (const [name, key] of [['admin', admin], ['mediator', mediator], ['fee treasury', feeTreasury]] as const) {
    if (key.equals(deployer)) out.push(`${name} must not be the deployer (the deployer key is discarded after deploy)`);
    if (key.equals(web3.PublicKey.default)) out.push(`${name} must not be the default (all-zero) key`);
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const deployer = loadKeypair(args.keypair);
  const problems = roleProblems(deployer.publicKey, args.admin, args.mediator, args.feeTreasury);
  if (problems.length) usage(problems.join('\n'));

  const cfg = clusterConfig('devnet', { rpcUrl: args.rpc });
  const client = new BlockAssistClient(cfg);
  const ids: ProgramIds = client.ids;
  const conn = client.connection;
  const usdcMint = DEVNET_USDC_MINT;

  if (args.idsFile) {
    const expected = JSON.parse(readFileSync(args.idsFile, 'utf8')) as Record<string, string>;
    for (const p of Object.keys(ids) as (keyof ProgramIds)[])
      if (expected[p] !== ids[p].toBase58()) {
        console.error(`error: SDK program ID for ${p} is ${ids[p].toBase58()}, ${args.idsFile} says ${expected[p]}. Run set-program-ids and regenerate the SDK IDLs.`);
        process.exit(1);
      }
  }

  console.log(`RPC          ${args.rpc}`);
  console.log(`deployer     ${deployer.publicKey.toBase58()} (signer, payer, upgrade authority)`);
  console.log(`usdc mint    ${usdcMint.toBase58()} (SDK DEVNET_USDC_MINT)`);
  console.log(`admin        ${args.admin.toBase58()}`);
  console.log(`mediator     ${args.mediator.toBase58()}`);
  console.log(`fee treasury ${args.feeTreasury.toBase58()}`);

  const mintInfo = await conn.getAccountInfo(usdcMint);
  if (!mintInfo) throw new Error(`USDC mint ${usdcMint.toBase58()} does not exist on this cluster`);

  for (const p of CONFIG_PROGRAMS) {
    const acc = await conn.getAccountInfo(ids[p]);
    if (!acc?.executable) throw new Error(`${p} program ${ids[p].toBase58()} is not deployed on this cluster; deploy it first`);
  }

  const authority = deployer.publicKey;
  const ixs: { name: string; ix: TransactionInstruction }[] = [];
  const existing = {
    escrow: await fetchEscrowConfig(conn, ids),
    marketplace: await fetchMarketplaceConfig(conn, ids),
    collateral: await fetchCollateralConfig(conn, ids),
    dispute: await fetchDisputeConfig(conn, ids),
  };
  const show = (o: object): string =>
    Object.entries(o)
      .map(([k, v]) => `${k}=${typeof v === 'object' && v !== null && 'toBase58' in v ? (v as PublicKey).toBase58() : String(v)}`)
      .join(' ');

  if (existing.escrow) console.log(`escrow config exists: ${show(existing.escrow)}`);
  else ixs.push({ name: 'escrow', ix: escrowInitializeConfigIx(ids, { authority, usdcMint, admin: args.admin }) });
  if (existing.marketplace) console.log(`marketplace config exists: ${show(existing.marketplace)}`);
  else ixs.push({ name: 'marketplace', ix: marketplaceInitializeConfigIx(ids, { authority, usdcMint, admin: args.admin, feeTreasury: args.feeTreasury }) });
  if (existing.collateral) console.log(`collateral config exists: ${show(existing.collateral)}`);
  else ixs.push({ name: 'collateral', ix: collateralInitializeConfigIx(ids, { authority, usdcMint, admin: args.admin }) });
  if (existing.dispute) console.log(`dispute config exists: ${show(existing.dispute)}`);
  else ixs.push({ name: 'dispute', ix: disputeInitializeConfigIx(ids, { authority, usdcMint, admin: args.admin, mediator: args.mediator }) });

  if (ixs.length === 0) {
    console.log('All configs already initialised; nothing to do.');
    return;
  }
  for (const { name, ix } of ixs) {
    if (args.dryRun) {
      console.log(`[dry run] would initialise ${name} config`);
      continue;
    }
    const sig = await client.send([ix], [deployer]);
    console.log(`initialised ${name} config: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
  }
}

main().catch((e: unknown) => {
  console.error(`error: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
