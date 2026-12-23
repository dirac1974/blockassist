// Anchor event parsing from transaction logs. Layouts are derived from the Rust structs in
// contracts/programs/{escrow,marketplace,dispute}/src/lib.rs; switch to the committed IDLs
// (contracts/idl/, SDK-001) once they land.
import { BorshReader, bytesEqual, discriminator, fromB64, toB58 } from "./codec.ts";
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

const FINALIZE_MODES = ["manual", "optimistic"] as const;

type Decoder = (r: BorshReader) => Record<string, unknown>;

function enumOf<T extends readonly string[]>(values: T, r: BorshReader): T[number] {
  const i = r.u8();
  if (i >= values.length) throw new Error(`enum index ${i} out of range`);
  return values[i];
}

const DECODERS: Record<ProgramName, Record<string, Decoder>> = {
  escrow: {
    EscrowEvent: (r) => ({
      order_id: r.hex32(),
      from: enumOf(ESCROW_STATES, r),
      to: enumOf(ESCROW_STATES, r),
      actor: r.pubkey(),
      slot: r.u64(),
    }),
    EscrowFunded: (r) => ({ amount: r.u64() }),
    EscrowDelivered: (r) => ({
      delivered_at: r.i64(),
      finalize_eligible_at: r.i64(),
      deliverable_hash: r.hex32(),
    }),
    EscrowFinalized: (r) => ({ amount: r.u64(), mode: enumOf(FINALIZE_MODES, r) }),
    EscrowDisputed: (r) => ({ disputer: r.pubkey(), resolve_deadline: r.i64() }),
    EscrowResolved: (r) => ({ refund_customer: r.bool(), amount: r.u64() }),
    EscrowRefunded: (r) => ({ amount: r.u64() }),
    EscrowReclaimed: (r) => ({ amount: r.u64(), deadline: r.i64() }),
    EscrowClosed: (r) => ({ order_id: r.hex32(), actor: r.pubkey() }),
  },
  marketplace: {
    ListingEvent: (r) => ({
      listing_id: r.hex32(),
      from: enumOf(LISTING_STATES, r),
      to: enumOf(LISTING_STATES, r),
      actor: r.pubkey(),
      slot: r.u64(),
    }),
    ListingAccepted: (r) => ({ taker: r.pubkey(), price_usdc_base: r.u64() }),
    FeeForfeited: (r) => ({ listing_id: r.hex32(), amount: r.u64() }),
  },
  dispute: {
    CaseOpened: (r) => ({
      escrow: r.pubkey(),
      opener: r.pubkey(),
      bond_amount: r.u64(),
      evidence_deadline: r.i64(),
      ruling_deadline: r.i64(),
      collateral_locked: r.bool(),
    }),
    EvidenceSubmitted: (r) => ({ escrow: r.pubkey(), party: r.u8(), evidence_hash: r.hex32() }),
    CaseRuled: (r) => ({
      escrow: r.pubkey(),
      mediator: r.pubkey(),
      refund_customer: r.bool(),
      winner: r.pubkey(),
      bond_amount: r.u64(),
    }),
    CaseExpired: (r) => ({ escrow: r.pubkey(), bond_refunded: r.u64() }),
    MediatorChanged: (r) => ({ mediator: r.pubkey() }),
  },
};

const DISCRIMINATORS: { program: ProgramName; name: string; disc: Uint8Array }[] = Object.entries(DECODERS)
  .flatMap(([program, decs]) =>
    Object.keys(decs).map((name) => ({ program: program as ProgramName, name, disc: discriminator("event", name) }))
  );

export function eventDiscriminators(): Record<string, string> {
  return Object.fromEntries(DISCRIMINATORS.map((d) => [d.name, toB58(d.disc)]));
}

export interface DecodedEvent {
  program: ProgramName;
  name: string;
  data: Record<string, unknown>;
}

export function decodeEvent(program: ProgramName, payload: Uint8Array): DecodedEvent | null {
  if (payload.length < 8) return null;
  const head = payload.slice(0, 8);
  const match = DISCRIMINATORS.find((d) => d.program === program && bytesEqual(d.disc, head));
  if (!match) return null;
  const r = new BorshReader(payload.slice(8));
  const data = DECODERS[program][match.name](r);
  return { program, name: match.name, data };
}

export interface ParsedEvent extends DecodedEvent {
  // Position of the event in the transaction's log stream; with the signature it is the idempotency key.
  event_index: number;
}

export class LogsTruncatedError extends Error {}

// Walks the invoke/success stack so events emitted inside CPIs (escrow -> marketplace accept_listing,
// dispute rule -> escrow resolve_dispute) are attributed to the program that emitted them.
export function parseLogs(logs: string[], ids: ProgramIds): ParsedEvent[] {
  const byId = new Map<string, ProgramName>(Object.entries(ids).map(([k, v]) => [v, k as ProgramName]));
  const stack: string[] = [];
  const out: ParsedEvent[] = [];
  let index = 0;
  for (const line of logs) {
    if (line === "Log truncated") throw new LogsTruncatedError("transaction logs truncated");
    const invoke = /^Program (\w+) invoke \[\d+\]$/.exec(line);
    if (invoke) {
      stack.push(invoke[1]);
      continue;
    }
    const done = /^Program (\w+) (success|failed)/.exec(line);
    if (done) {
      if (stack[stack.length - 1] === done[1]) stack.pop();
      continue;
    }
    if (line.startsWith("Program data: ")) {
      const current = stack[stack.length - 1];
      const program = current ? byId.get(current) : undefined;
      const position = index++;
      if (!program) continue;
      let payload: Uint8Array;
      try {
        payload = fromB64(line.slice("Program data: ".length).trim());
      } catch {
        continue;
      }
      const ev = decodeEvent(program, payload);
      if (ev) out.push({ ...ev, event_index: position });
    }
  }
  return out;
}

const ESCROW_HEADS = new Set(["EscrowEvent"]);
const LISTING_HEADS = new Set(["ListingEvent"]);

// Escrow and listing detail events (EscrowFunded, ListingAccepted, ...) carry no key of their own;
// they follow the EscrowEvent / ListingEvent of the same instruction. Copy the key onto them.
export function attachKeys(events: ParsedEvent[]): ParsedEvent[] {
  let orderId: string | undefined;
  let listingId: string | undefined;
  let listingLister: string | undefined;
  return events.map((e) => {
    if (e.program === "escrow") {
      if (ESCROW_HEADS.has(e.name)) orderId = e.data.order_id as string;
      else if (!("order_id" in e.data) && orderId) return { ...e, data: { ...e.data, order_id: orderId } };
    }
    if (e.program === "marketplace") {
      if (LISTING_HEADS.has(e.name)) {
        listingId = e.data.listing_id as string;
        listingLister = e.data.actor as string;
      } else if (e.name === "ListingAccepted" && listingId) {
        return { ...e, data: { ...e.data, listing_id: listingId, lister_hint: listingLister } };
      }
    }
    return e;
  });
}
