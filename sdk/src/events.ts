import { BN, type IdlEvents } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';
import type { EscrowStatus, FinalizeMode, ListingStatus } from './accounts.js';
import type { ProgramIds } from './config.js';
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

const ALL: ProgramName[] = ['escrow', 'marketplace', 'collateral', 'dispute', 'registry'];
const INVOKE = /^Program (\S+) invoke \[\d+\]$/;
const EXIT = /^Program (\S+) (success|failed)/;
const DATA = 'Program data: ';

// Events emitted by BlockAssist programs in a transaction's log messages, in log order, including
// CPI'd programs (each "Program data:" line is attributed to the program executing at that point).
// Names are camelCase as in the IDL types (e.g. "escrowEvent", "caseRuled"); undecodable lines are skipped.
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

export function parseTransactionEvents(
  ids: ProgramIds,
  tx: { meta?: { logMessages?: string[] | null } | null } | null,
): BlockAssistEvent[] {
  return parseEvents(ids, tx?.meta?.logMessages ?? []);
}
