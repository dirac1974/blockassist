import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { attachKeys, eventDiscriminators, LogsTruncatedError, parseLogs } from "../supabase/functions/_shared/events.ts";
import { decodeEscrowAccount, decodeListingAccount } from "../supabase/functions/_shared/accounts.ts";
import { DEFAULT_PROGRAM_IDS as IDS } from "../supabase/functions/_shared/programs.ts";
import { disc, eventLine, STATE, Writer } from "./helpers.ts";
import { base58 } from "@scure/base";

const assistant = Keypair.generate().publicKey.toBase58();
const customer = Keypair.generate().publicKey.toBase58();
const orderId = Buffer.alloc(32, 0xab);
const listingId = Buffer.alloc(32, 0x11);

describe("event discriminators", () => {
  it("are sha256('event:<Name>')[0..8]", () => {
    const d = eventDiscriminators();
    expect(d.EscrowEvent).toBe(base58.encode(disc("event", "EscrowEvent")));
    expect(d.CaseRuled).toBe(base58.encode(disc("event", "CaseRuled")));
    expect(new Set(Object.values(d)).size).toBe(Object.keys(d).length);
  });
});

describe("parseLogs", () => {
  const acceptLogs = [
    `Program ${IDS.escrow} invoke [1]`,
    "Program log: Instruction: AcceptListing",
    `Program ${IDS.marketplace} invoke [2]`,
    "Program log: Instruction: AcceptListing",
    eventLine("ListingEvent", new Writer().raw(listingId).u8(0).u8(1).key(assistant).u64(77n)),
    eventLine("ListingAccepted", new Writer().key(customer).u64(20_000_000n)),
    `Program ${IDS.marketplace} consumed 1000 of 200000 compute units`,
    `Program ${IDS.marketplace} success`,
    eventLine("EscrowEvent", new Writer().raw(orderId).u8(STATE.funded).u8(STATE.in_progress).key(assistant).u64(77n)),
    `Program ${IDS.escrow} success`,
  ];

  it("attributes events to the emitting program across CPIs", () => {
    const evs = parseLogs(acceptLogs, IDS);
    expect(evs.map((e) => `${e.program}.${e.name}#${e.event_index}`)).toEqual([
      "marketplace.ListingEvent#0",
      "marketplace.ListingAccepted#1",
      "escrow.EscrowEvent#2",
    ]);
    expect(evs[2].data).toEqual({ order_id: "ab".repeat(32), from: "funded", to: "in_progress", actor: assistant, slot: "77" });
    expect(evs[0].data.from).toBe("open");
    expect(evs[0].data.to).toBe("accepted");
  });

  it("ignores data from unknown programs and unknown discriminators but keeps indexes stable", () => {
    const logs = [
      "Program Other1111111111111111111111111111111111111 invoke [1]",
      eventLine("EscrowEvent", new Writer().raw(orderId).u8(0).u8(1).key(customer).u64(1n)),
      "Program Other1111111111111111111111111111111111111 success",
      `Program ${IDS.escrow} invoke [1]`,
      `Program data: ${Buffer.alloc(16, 7).toString("base64")}`,
      eventLine("EscrowEvent", new Writer().raw(orderId).u8(0).u8(1).key(customer).u64(1n)),
      eventLine("EscrowFunded", new Writer().u64(5_000_000n)),
      `Program ${IDS.escrow} success`,
    ];
    const evs = attachKeys(parseLogs(logs, IDS));
    expect(evs.map((e) => [e.name, e.event_index])).toEqual([["EscrowEvent", 2], ["EscrowFunded", 3]]);
    expect(evs[1].data).toEqual({ amount: "5000000", order_id: "ab".repeat(32) });
  });

  it("decodes every escrow detail event layout", () => {
    const hash = Buffer.alloc(32, 0xcd);
    const logs = [
      `Program ${IDS.escrow} invoke [1]`,
      eventLine("EscrowEvent", new Writer().raw(orderId).u8(STATE.in_progress).u8(STATE.awaiting_acceptance).key(assistant).u64(9n)),
      eventLine("EscrowDelivered", new Writer().i64(1_765_000_000n).i64(1_765_259_200n).raw(hash)),
      eventLine("EscrowFinalized", new Writer().u64(3n).u8(1)),
      eventLine("EscrowDisputed", new Writer().key(customer).i64(42n)),
      eventLine("EscrowResolved", new Writer().bool(true).u64(4n)),
      eventLine("EscrowRefunded", new Writer().u64(5n)),
      eventLine("EscrowReclaimed", new Writer().u64(6n).i64(7n)),
      eventLine("EscrowClosed", new Writer().raw(orderId).key(customer)),
      `Program ${IDS.escrow} success`,
    ];
    const d = parseLogs(logs, IDS).map((e) => e.data);
    expect(d[1]).toEqual({ delivered_at: 1_765_000_000, finalize_eligible_at: 1_765_259_200, deliverable_hash: "cd".repeat(32) });
    expect(d[2]).toEqual({ amount: "3", mode: "optimistic" });
    expect(d[3]).toEqual({ disputer: customer, resolve_deadline: 42 });
    expect(d[4]).toEqual({ refund_customer: true, amount: "4" });
    expect(d[5]).toEqual({ amount: "5" });
    expect(d[6]).toEqual({ amount: "6", deadline: 7 });
    expect(d[7]).toEqual({ order_id: "ab".repeat(32), actor: customer });
  });

  it("decodes dispute events", () => {
    const escrow = Keypair.generate().publicKey.toBase58();
    const logs = [
      `Program ${IDS.dispute} invoke [1]`,
      eventLine("CaseOpened", new Writer().key(escrow).key(customer).u64(10_000_000n).i64(100n).i64(200n).bool(true)),
      eventLine("EvidenceSubmitted", new Writer().key(escrow).u8(1).raw(Buffer.alloc(32, 1))),
      eventLine("CaseRuled", new Writer().key(escrow).key(assistant).bool(false).key(assistant).u64(10_000_000n)),
      eventLine("CaseExpired", new Writer().key(escrow).u64(10_000_000n)),
      `Program ${IDS.dispute} success`,
    ];
    const d = parseLogs(logs, IDS).map((e) => e.data);
    expect(d[0]).toEqual({ escrow, opener: customer, bond_amount: "10000000", evidence_deadline: 100, ruling_deadline: 200, collateral_locked: true });
    expect(d[1]).toEqual({ escrow, party: 1, evidence_hash: "01".repeat(32) });
    expect(d[2]).toEqual({ escrow, mediator: assistant, refund_customer: false, winner: assistant, bond_amount: "10000000" });
    expect(d[3]).toEqual({ escrow, bond_refunded: "10000000" });
  });

  it("refuses truncated logs instead of silently missing events", () => {
    expect(() => parseLogs([`Program ${IDS.escrow} invoke [1]`, "Log truncated"], IDS)).toThrow(LogsTruncatedError);
  });

  it("rejects an out-of-range enum", () => {
    const logs = [`Program ${IDS.escrow} invoke [1]`, eventLine("EscrowEvent", new Writer().raw(orderId).u8(9).u8(1).key(customer).u64(1n))];
    expect(() => parseLogs(logs, IDS)).toThrow(/enum/);
  });
});

describe("account decoders", () => {
  it("decode an Escrow account", () => {
    const mint = Keypair.generate().publicKey.toBase58();
    const buf = new Writer().raw(disc("account", "Escrow")).key(customer).raw(Buffer.alloc(32)).key(assistant)
      .raw(orderId).raw(listingId).raw(Buffer.alloc(32, 2)).raw(Buffer.alloc(32, 3)).raw(Buffer.alloc(32))
      .key(mint).u64(20_000_000n).u8(STATE.funded).i64(1n).i64(2n).i64(0n).i64(0n).i64(0n).i64(0n).bool(false).u8(254).build();
    const a = decodeEscrowAccount(buf);
    expect(a).toMatchObject({ customer, expected_assistant: assistant, order_id: "ab".repeat(32), listing_id: "11".repeat(32), usdc_mint: mint, amount: "20000000", state: "funded", created_at: 1 });
  });

  it("decode a Listing account and refuse the wrong discriminator", () => {
    const mint = Keypair.generate().publicKey.toBase58();
    const buf = new Writer().raw(disc("account", "Listing")).key(assistant).raw(Buffer.alloc(32)).raw(listingId)
      .raw(Buffer.alloc(32, 4)).key(mint).u64(15_000_000n).str("Grocery run (fake)").u8(0).i64(10n).i64(20n).i64(0n).u64(50_000n).u8(255).build();
    expect(decodeListingAccount(buf)).toMatchObject({ lister: assistant, title: "Grocery run (fake)", price_usdc_base: "15000000", state: "open", expires_at: 20 });
    expect(() => decodeEscrowAccount(buf)).toThrow(/not a Escrow/);
  });
});
