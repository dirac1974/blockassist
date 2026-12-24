import { BN, utils, type IdlEvents } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';
import type { EscrowStatus, FinalizeMode, ListingStatus, RideParty, RideSettledBy, RideStatus } from './accounts.js';
import type { ProgramIds } from './config.js';
import { eventAuthorityPda } from './pda.js';
import { compiledIdl, type IdlByProgram, type ProgramName } from './programs.js';

// Anchor-decoded values -> SDK values: BN -> bigint, byte arrays -> Uint8Array, unit enums -> variant name.
export type Normalized<T> = [T] extends [BN]
  ? bigint
  : [T] extends [PublicKey]
    ? PublicKey
    : [T] extends [number[]]
      ? Uint8Array
      : [T] extends [string | number | boolean]
        ? T
        : 'awaitingAcceptance' extends keyof T
          ? EscrowStatus
          : 'optimistic' extends keyof T
            ? FinalizeMode
            : 'expired' extends keyof T
              ? ListingStatus
              : 'onTheWay' extends keyof T
                ? RideStatus
                : 'fallback' extends keyof T
                  ? RideSettledBy
                  : [keyof T] extends ['rider' | 'driver']
                    ? RideParty
                    : { [K in keyof T]: Normalized<T[K]> };

export function normalize(value: unknown): unknown {
  if (BN.isBN(value)) return BigInt((value as BN).toString());
  if (value instanceof PublicKey) return value;
  if (Array.isArray(value)) {
    return value.every((v) => typeof v === 'number') ? Uint8Array.from(value) : value.map(normalize);
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 1 && entries[0][1] && typeof entries[0][1] === 'object' && Object.keys(entries[0][1]).length === 0) {
      const k = entries[0][0];
      return k.charAt(0).toUpperCase() + k.slice(1);
    }
    return Object.fromEntries(entries.map(([k, v]) => [k, normalize(v)]));
  }
  return value;
}

export type ProgramEvent<P extends ProgramName> = {
  [N in keyof IdlEvents<IdlByProgram[P]>]: { program: P; name: N; data: Normalized<IdlEvents<IdlByProgram[P]>[N]> };
}[keyof IdlEvents<IdlByProgram[P]>];

export type BlockAssistEvent = { [P in ProgramName]: ProgramEvent<P> }[ProgramName];

export type EscrowEventName = ProgramEvent<'escrow'>['name'];
export type MarketplaceEventName = ProgramEvent<'marketplace'>['name'];
export type CollateralEventName = ProgramEvent<'collateral'>['name'];
export type DisputeEventName = ProgramEvent<'dispute'>['name'];
export type RegistryEventName = ProgramEvent<'registry'>['name'];
export type RidesEventName = ProgramEvent<'rides'>['name'];
export type JuryEventName = ProgramEvent<'jury'>['name'];

const ALL: ProgramName[] = ['escrow', 'marketplace', 'collateral', 'dispute', 'registry', 'rides', 'jury'];
const INVOKE = /^Program (\S+) invoke \[\d+\]$/;
const EXIT = /^Program (\S+) (success|failed)/;
const DATA = 'Program data: ';

// sha256("anchor:event")[..8], little-endian: the instruction tag of an emit_cpi! self-invocation.
export const EVENT_IX_TAG = Uint8Array.from([0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]);

// One inner (CPI) instruction with resolved keys.
export interface InnerInstruction {
  programId: PublicKey;
  accounts: readonly PublicKey[];
  data: Uint8Array;
}

function startsWith(data: Uint8Array, prefix: Uint8Array): boolean {
  if (data.length < prefix.length) return false;
  return prefix.every((b, i) => data[i] === b);
}

// Events emitted with emit_cpi! (all BlockAssist programs since CONTRACT-005), in execution order.
// An inner instruction counts only if it is addressed to one of our programs, carries the event
// tag and names that program's event authority PDA as its account: the program's event handler
// requires that PDA to sign, which only the program itself can do, so a successful transaction
// cannot contain a forged one. Callers must pass inner instructions of successful transactions only.
export function parseCpiEvents(
  ids: ProgramIds,
  inner: readonly InnerInstruction[],
  programs: readonly ProgramName[] = ALL,
): BlockAssistEvent[] {
  const byId = new Map<string, ProgramName>(programs.map((p) => [ids[p].toBase58(), p]));
  const out: BlockAssistEvent[] = [];
  for (const ix of inner) {
    const program = byId.get(ix.programId.toBase58());
    if (!program || !startsWith(ix.data, EVENT_IX_TAG)) continue;
    if (ix.accounts.length < 1 || !ix.accounts[0].equals(eventAuthorityPda(ids[program]))) continue;
    const payload = Buffer.from(ix.data.subarray(EVENT_IX_TAG.length)).toString('base64');
    const ev = compiledIdl(program).coder.events.decode(payload);
    if (ev) out.push({ program, name: ev.name, data: normalize(ev.data) } as BlockAssistEvent);
  }
  return out;
}

// Events emitted with emit! (programs deployed before CONTRACT-005) from a transaction's log
// messages, in log order, including CPI'd programs (each "Program data:" line is attributed to the
// program executing at that point). Logs can be truncated by the runtime; prefer
// parseTransactionEvents. Names are camelCase as in the IDL types (e.g. "escrowEvent",
// "caseRuled"); undecodable lines are skipped.
export function parseEvents(ids: ProgramIds, logs: readonly string[], programs: readonly ProgramName[] = ALL): BlockAssistEvent[] {
  const byId = new Map<string, ProgramName>(programs.map((p) => [ids[p].toBase58(), p]));
  const stack: string[] = [];
  const out: BlockAssistEvent[] = [];
  for (const line of logs) {
    const invoke = INVOKE.exec(line);
    if (invoke) {
      stack.push(invoke[1]);
      continue;
    }
    if (EXIT.test(line)) {
      stack.pop();
      continue;
    }
    if (!line.startsWith(DATA)) continue;
    const program = byId.get(stack[stack.length - 1] ?? '');
    if (!program) continue;
    const ev = compiledIdl(program).coder.events.decode(line.slice(DATA.length));
    if (ev) out.push({ program, name: ev.name, data: normalize(ev.data) } as BlockAssistEvent);
  }
  return out;
}

// The subset of a getTransaction response (legacy or v0, non-parsed encoding) the parser reads.
export interface TransactionLike {
  transaction: { message: { staticAccountKeys?: PublicKey[]; accountKeys?: PublicKey[] } };
  meta?: {
    err?: unknown;
    logMessages?: string[] | null;
    innerInstructions?: { index: number; instructions: { programIdIndex: number; accounts: number[]; data: string }[] }[] | null;
    loadedAddresses?: { writable: PublicKey[]; readonly: PublicKey[] } | null;
  } | null;
}

// Inner instructions of a transaction in execution order, with account indexes resolved
// (static keys, then address-lookup-table writable, then readonly keys).
export function innerInstructions(tx: TransactionLike): InnerInstruction[] {
  const msg = tx.transaction.message;
  const keys = [
    ...(msg.staticAccountKeys ?? msg.accountKeys ?? []),
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const groups = [...(tx.meta?.innerInstructions ?? [])].sort((a, b) => a.index - b.index);
  const out: InnerInstruction[] = [];
  for (const group of groups) {
    for (const ix of group.instructions) {
      const programId = keys[ix.programIdIndex];
      if (!programId) continue;
      out.push({ programId, accounts: ix.accounts.map((i) => keys[i]).filter((k) => !!k), data: utils.bytes.bs58.decode(ix.data) });
    }
  }
  return out;
}

// All BlockAssist events of a confirmed transaction (connection.getTransaction(sig,
// { maxSupportedTransactionVersion: 0 })). A failed transaction has no events. emit_cpi! events
// come from the inner instructions; if there are none (programs deployed before CONTRACT-005),
// the log messages are parsed instead.
export function parseTransactionEvents(ids: ProgramIds, tx: TransactionLike | null): BlockAssistEvent[] {
  if (!tx?.meta || tx.meta.err) return [];
  const cpi = parseCpiEvents(ids, innerInstructions(tx));
  if (cpi.length > 0) return cpi;
  return parseEvents(ids, tx.meta.logMessages ?? []);
}
