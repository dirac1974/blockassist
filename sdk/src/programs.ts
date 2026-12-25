import { BN, BorshCoder, Program, type Idl, type Provider } from '@coral-xyz/anchor';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import {
  Connection,
  PublicKey,
  SystemProgram,
  SYSVAR_RENT_PUBKEY,
  TransactionInstruction,
  type AccountMeta,
} from '@solana/web3.js';
import type { ProgramIds } from './config.js';
import { eventAuthorityPda } from './pda.js';
import type { Collateral } from './idl/collateral.js';
import type { Dispute } from './idl/dispute.js';
import type { Escrow } from './idl/escrow.js';
import type { Jury } from './idl/jury.js';
import type { Marketplace } from './idl/marketplace.js';
import type { Registry } from './idl/registry.js';
import type { Rides } from './idl/rides.js';
import { collateralIdl, disputeIdl, escrowIdl, juryIdl, marketplaceIdl, registryIdl, ridesIdl } from './idl/raw.js';

export interface IdlByProgram {
  escrow: Escrow;
  marketplace: Marketplace;
  collateral: Collateral;
  dispute: Dispute;
  registry: Registry;
  rides: Rides;
  jury: Jury;
}
export type ProgramName = keyof IdlByProgram;

const RAW_IDLS: { [K in ProgramName]: IdlByProgram[K] } = {
  escrow: escrowIdl,
  marketplace: marketplaceIdl,
  collateral: collateralIdl,
  dispute: disputeIdl,
  registry: registryIdl,
  rides: ridesIdl,
  jury: juryIdl,
};

export type BlockAssistPrograms = { [K in ProgramName]: Program<IdlByProgram[K]> };

// Anchor Program clients (camelCase IDL, typed `methods`/`account` namespaces) bound to `ids`.
export function createPrograms(ids: ProgramIds, providerOrConnection: Provider | Connection): BlockAssistPrograms {
  const provider: Provider =
    providerOrConnection instanceof Connection ? { connection: providerOrConnection } : providerOrConnection;
  const make = <K extends ProgramName>(k: K): Program<IdlByProgram[K]> =>
    new Program<IdlByProgram[K]>({ ...RAW_IDLS[k], address: ids[k].toBase58() } as IdlByProgram[K], provider);
  return {
    escrow: make('escrow'),
    marketplace: make('marketplace'),
    collateral: make('collateral'),
    dispute: make('dispute'),
    registry: make('registry'),
    rides: make('rides'),
    jury: make('jury'),
  };
}

interface Compiled {
  idl: Idl;
  coder: BorshCoder;
}
const compiled = new Map<ProgramName, Compiled>();

// camelCase IDL + Borsh coder per program, built once. No network access: the placeholder
// connection is never used.
export function compiledIdl(name: ProgramName): Compiled {
  let c = compiled.get(name);
  if (!c) {
    const program = new Program(RAW_IDLS[name] as Idl, { connection: new Connection('http://127.0.0.1:8899') });
    c = { idl: program.idl, coder: program.coder as BorshCoder };
    compiled.set(name, c);
  }
  return c;
}

type IxOf<I extends Idl> = I['instructions'][number];
export type InstructionName<P extends ProgramName> = IxOf<IdlByProgram[P]>['name'];
type IxNamed<P extends ProgramName, N extends InstructionName<P>> = Extract<IxOf<IdlByProgram[P]>, { name: N }>;
type AccountItem<P extends ProgramName, N extends InstructionName<P>> = IxNamed<P, N>['accounts'][number];
type OptionalNames<P extends ProgramName, N extends InstructionName<P>> = Extract<
  AccountItem<P, N>,
  { optional: true }
>['name'];

const DEFAULT_ACCOUNTS = {
  systemProgram: SystemProgram.programId,
  tokenProgram: TOKEN_PROGRAM_ID,
  associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
  rent: SYSVAR_RENT_PUBKEY,
} as const;
// emit_cpi! adds `eventAuthority` and `program` (the instruction's own program) to an instruction.
type DefaultName = keyof typeof DEFAULT_ACCOUNTS | 'eventAuthority' | 'program';

// Every account of the instruction by its IDL (camelCase) name. Optional accounts take null;
// system/token/ATA programs default to their canonical IDs; `eventAuthority` and `program`
// (emit_cpi!) default to the instruction's own program.
export type IxAccounts<P extends ProgramName, N extends InstructionName<P>> = {
  [K in Exclude<AccountItem<P, N>['name'], DefaultName | OptionalNames<P, N>>]: PublicKey;
} & { [K in Extract<AccountItem<P, N>['name'], OptionalNames<P, N>>]: PublicKey | null } & {
  [K in Extract<AccountItem<P, N>['name'], DefaultName>]?: PublicKey;
};

interface FlatAccount {
  name: string;
  writable?: boolean;
  signer?: boolean;
  optional?: boolean;
}

function flatten(items: readonly unknown[]): FlatAccount[] {
  const out: FlatAccount[] = [];
  for (const item of items as Array<FlatAccount & { accounts?: unknown[] }>) {
    if (item.accounts) out.push(...flatten(item.accounts));
    else out.push(item);
  }
  return out;
}

// Account metas in IDL order with the IDL's signer/writable flags. A missing optional account is
// replaced by the program ID (read-only, non-signer), as Anchor's client does.
export function accountMetas(
  program: ProgramName,
  programId: PublicKey,
  ixName: string,
  accounts: Record<string, PublicKey | null | undefined>,
): AccountMeta[] {
  const ix = compiledIdl(program).idl.instructions.find((i) => i.name === ixName);
  if (!ix) throw new Error(`${program}: unknown instruction ${ixName}`);
  return flatten(ix.accounts).map((acc) => {
    let pubkey = accounts[acc.name];
    if (pubkey === undefined && acc.name in DEFAULT_ACCOUNTS) pubkey = DEFAULT_ACCOUNTS[acc.name as keyof typeof DEFAULT_ACCOUNTS];
    if (pubkey === undefined && acc.name === 'eventAuthority') pubkey = eventAuthorityPda(programId);
    if (pubkey === undefined && acc.name === 'program') pubkey = programId;
    if (pubkey === null || pubkey === undefined) {
      if (acc.optional) return { pubkey: programId, isSigner: false, isWritable: false };
      throw new Error(`${program}.${ixName}: missing account ${acc.name}`);
    }
    return { pubkey, isSigner: !!acc.signer, isWritable: !!acc.writable };
  });
}

// Converts bigint (u64/i64) to BN and Uint8Array to number[] for the Borsh coder.
function toCoderValue(v: unknown): unknown {
  if (typeof v === 'bigint') return new BN(v.toString());
  if (v instanceof Uint8Array) return Array.from(v);
  return v;
}

export function buildInstruction<P extends ProgramName, N extends InstructionName<P>>(
  program: P,
  ids: ProgramIds,
  ixName: N,
  args: Record<string, unknown>,
  accounts: IxAccounts<P, N>,
): TransactionInstruction {
  const programId = ids[program];
  const coderArgs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args)) coderArgs[k] = toCoderValue(v);
  const data = compiledIdl(program).coder.instruction.encode(ixName, coderArgs);
  const keys = accountMetas(program, programId, ixName, accounts as Record<string, PublicKey | null>);
  return new TransactionInstruction({ programId, keys, data });
}
