// BlockAssist events from a transaction's inner instructions. The programs emit with Anchor's
// emit_cpi!: a self-CPI whose data is the event tag + event discriminator + borsh fields and whose
// only account is the program's event authority PDA. Logs are not read: they can be truncated.
// EVENT_LAYOUTS must match contracts/idl/*.json; tests/idl-parity.test.ts fails when it does not.
import { BorshReader, bytesEqual, discriminator, fromB58 } from "./codec.ts";
import { eventAuthorityPda } from "./pda.ts";
import type { ProgramIds, ProgramName } from "./programs.ts";

export const ESCROW_STATES = [
  "initialized",
  "funded",
  "in_progress",
  "awaiting_acceptance",
  "completed",
  "disputed",
  "refunded",
  "cancelled",
] as const;
export type EscrowState = (typeof ESCROW_STATES)[number];

export const LISTING_STATES = ["open", "accepted", "cancelled", "expired"] as const;
export type ListingState = (typeof LISTING_STATES)[number];

export const EVENT_ENUMS = {
  EscrowState: ESCROW_STATES,
  ListingState: LISTING_STATES,
  FinalizeMode: ["manual", "optimistic"],
} as const;

export type FieldType = "pubkey" | "bytes32" | "u8" | "u64" | "i64" | "bool" | keyof typeof EVENT_ENUMS;
export type EventLayout = readonly (readonly [field: string, type: FieldType])[];

const ADMIN_EVENTS: Record<string, EventLayout> = {
  AdminProposed: [["admin", "pubkey"], ["proposed", "pubkey"]],
  AdminChanged: [["previous", "pubkey"], ["admin", "pubkey"]],
  PauseChanged: [["paused", "bool"], ["admin", "pubkey"]],
};

export const EVENT_LAYOUTS: Record<ProgramName, Record<string, EventLayout>> = {
  escrow: {
    ...ADMIN_EVENTS,
    EscrowEvent: [
      ["escrow", "pubkey"],
      ["order_id", "bytes32"],
      ["from", "EscrowState"],
      ["to", "EscrowState"],
      ["actor", "pubkey"],
      ["slot", "u64"],
    ],
    EscrowFunded: [["escrow", "pubkey"], ["amount", "u64"]],
    EscrowDelivered: [
      ["escrow", "pubkey"],
      ["delivered_at", "i64"],
      ["finalize_eligible_at", "i64"],
      ["deliverable_hash", "bytes32"],
    ],
    EscrowFinalized: [["escrow", "pubkey"], ["amount", "u64"], ["mode", "FinalizeMode"]],
    EscrowDisputed: [["escrow", "pubkey"], ["disputer", "pubkey"], ["resolve_deadline", "i64"]],
    EscrowResolved: [["escrow", "pubkey"], ["refund_customer", "bool"], ["amount", "u64"]],
    EscrowRefunded: [["escrow", "pubkey"], ["amount", "u64"]],
    EscrowReclaimed: [["escrow", "pubkey"], ["amount", "u64"], ["deadline", "i64"]],
    EscrowClosed: [["escrow", "pubkey"], ["order_id", "bytes32"], ["actor", "pubkey"]],
  },
  marketplace: {
    ...ADMIN_EVENTS,
    FeeTreasuryChanged: [["previous", "pubkey"], ["fee_treasury", "pubkey"]],
    ListingEvent: [
      ["listing", "pubkey"],
      ["listing_id", "bytes32"],
      ["from", "ListingState"],
      ["to", "ListingState"],
      ["actor", "pubkey"],
      ["slot", "u64"],
    ],
    ListingAccepted: [["listing", "pubkey"], ["taker", "pubkey"], ["price_usdc_base", "u64"]],
    FeeForfeited: [["listing", "pubkey"], ["listing_id", "bytes32"], ["amount", "u64"]],
  },
  dispute: {
    ...ADMIN_EVENTS,
    MediatorChanged: [["previous", "pubkey"], ["mediator", "pubkey"]],
    CaseOpened: [
      ["case", "pubkey"],
      ["escrow", "pubkey"],
      ["opener", "pubkey"],
      ["bond_amount", "u64"],
      ["evidence_deadline", "i64"],
      ["ruling_deadline", "i64"],
      ["collateral_locked", "bool"],
    ],
    EvidenceSubmitted: [["case", "pubkey"], ["escrow", "pubkey"], ["party", "u8"], ["evidence_hash", "bytes32"]],
    CaseRuled: [
      ["case", "pubkey"],
      ["escrow", "pubkey"],
      ["mediator", "pubkey"],
      ["refund_customer", "bool"],
      ["winner", "pubkey"],
      ["bond_amount", "u64"],
    ],
    CaseExpired: [["case", "pubkey"], ["escrow", "pubkey"], ["bond_refunded", "u64"]],
  },
};

function readField(r: BorshReader, type: FieldType): unknown {
  switch (type) {
    case "pubkey":
      return r.pubkey();
    case "bytes32":
      return r.hex32();
    case "u8":
      return r.u8();
    case "u64":
      return r.u64();
    case "i64":
      return r.i64();
    case "bool":
      return r.bool();
    default: {
      const i = r.u8();
      const values: readonly string[] = EVENT_ENUMS[type];
      if (i >= values.length) throw new Error(`enum index ${i} out of range for ${type}`);
      return values[i];
    }
  }
}

const DISCRIMINATORS: { program: ProgramName; name: string; disc: Uint8Array }[] = Object.entries(EVENT_LAYOUTS)
  .flatMap(([program, events]) =>
    Object.keys(events).map((name) => ({ program: program as ProgramName, name, disc: discriminator("event", name) }))
  );

export interface DecodedEvent {
  program: ProgramName;
  name: string;
  data: Record<string, unknown>;
}

// One of our programs emitted something this build cannot read. Aborts the run (the cursor stays put)
// so a contract upgrade never makes the mirror skip events silently.
export class EventLayoutError extends Error {}

// payload = event discriminator + borsh fields.
export function decodeEvent(program: ProgramName, payload: Uint8Array): DecodedEvent {
  const head = payload.slice(0, 8);
  const match = DISCRIMINATORS.find((d) => d.program === program && bytesEqual(d.disc, head));
  if (!match) throw new EventLayoutError(`unknown ${program} event`);
  const r = new BorshReader(payload.slice(8));
  const data: Record<string, unknown> = {};
  try {
    for (const [field, type] of EVENT_LAYOUTS[program][match.name]) data[field] = readField(r, type);
  } catch (e) {
    throw new EventLayoutError(`${program}.${match.name}: ${(e as Error).message}`);
  }
  if (!r.done) throw new EventLayoutError(`${program}.${match.name}: trailing bytes`);
  return { program, name: match.name, data };
}

export interface ParsedEvent extends DecodedEvent {
  // Position among all inner instructions of the transaction; with the signature it is the
  // idempotency key. It depends only on the transaction, never on which events this build decodes.
  event_index: number;
}

// The subset of a getTransaction response (encoding "json") the indexer reads.
export interface TxResult {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    innerInstructions?:
      | { index: number; instructions: { programIdIndex: number; accounts: number[]; data: string }[] }[]
      | null;
    loadedAddresses?: { writable: string[]; readonly: string[] } | null;
  } | null;
  transaction: { message: { accountKeys: string[] } };
}

// sha256("anchor:event")[0..8], little-endian: the instruction tag of an emit_cpi! self-invocation.
const EVENT_IX_TAG = Uint8Array.from([0xe4, 0x45, 0xa5, 0x2e, 0x51, 0xcb, 0x9a, 0x1d]);

// All BlockAssist events of a transaction in execution order; none when it failed. An instruction
// counts only if it is addressed to one of our programs, carries the event tag and names that
// program's event authority PDA. The program requires that PDA to sign, which only the program can
// do, so a successful transaction cannot contain a forged event. Same rule as sdk/src/events.ts.
export function parseEvents(tx: TxResult, ids: ProgramIds): ParsedEvent[] {
  if (!tx.meta || tx.meta.err) return [];
  // null = the RPC node does not record inner instructions; "no events" would be a wrong answer.
  if (!tx.meta.innerInstructions) throw new Error("RPC response has no inner instructions; refusing to skip events");
  const byId = new Map<string, ProgramName>(Object.entries(ids).map(([k, v]) => [v, k as ProgramName]));
  const loaded = tx.meta.loadedAddresses;
  const keys = [...tx.transaction.message.accountKeys, ...(loaded?.writable ?? []), ...(loaded?.readonly ?? [])];
  const out: ParsedEvent[] = [];
  [...tx.meta.innerInstructions]
    .sort((a, b) => a.index - b.index)
    .flatMap((group) => group.instructions)
    .forEach((ix, event_index) => {
      const program = byId.get(keys[ix.programIdIndex]);
      if (!program) return;
      const data = fromB58(ix.data);
      if (!bytesEqual(data.slice(0, 8), EVENT_IX_TAG)) return;
      if (keys[ix.accounts[0]] !== eventAuthorityPda(ids[program])) return;
      out.push({ ...decodeEvent(program, data.slice(8)), event_index });
    });
  return out;
}
