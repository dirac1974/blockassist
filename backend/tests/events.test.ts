import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { EventLayoutError, parseEvents } from "../supabase/functions/_shared/events.ts";
import { DEFAULT_PROGRAM_IDS as IDS } from "../supabase/functions/_shared/programs.ts";
import { emitCpi, type FakeIx, txWith } from "./idl.ts";

// Field-by-field decoding of every event is covered by idl-parity.test.ts.
const key = () => Keypair.generate().publicKey.toBase58();
const escrow = key();
const listing = key();
const assistant = key();
const customer = key();
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

const accepted = emitCpi("escrow", "EscrowEvent", {
  escrow, order_id: Buffer.alloc(32, 0xab), from: "Funded", to: "InProgress", actor: assistant, slot: 77n,
});
const listingAccepted = emitCpi("marketplace", "ListingAccepted", { listing, taker: customer, price_usdc_base: 20_000_000n });
const transfer: FakeIx = { programId: TOKEN, accounts: [customer, assistant], data: Uint8Array.of(3, 1) };

describe("parseEvents", () => {
  it("reads events of every program in execution order, across CPIs and instruction groups", () => {
    const tx = txWith([[transfer], [transfer, listingAccepted, accepted]]);
    tx.meta!.innerInstructions!.reverse(); // groups are ordered by index, not by position in the response
    expect(parseEvents(tx, IDS).map((e) => `${e.program}.${e.name}#${e.event_index}`)).toEqual([
      "marketplace.ListingAccepted#2",
      "escrow.EscrowEvent#3",
    ]);
    expect(parseEvents(tx, IDS)[1].data).toEqual({
      escrow, order_id: "ab".repeat(32), from: "funded", to: "in_progress", actor: assistant, slot: "77",
    });
  });

  it("resolves accounts loaded from address lookup tables", () => {
    const tx = txWith([[accepted]], { loaded: [IDS.escrow, ...accepted.accounts] });
    expect(parseEvents(tx, IDS)).toHaveLength(1);
  });

  it("a failed transaction has no events", () => {
    expect(parseEvents(txWith([[accepted]], { err: { InstructionError: [0, { Custom: 6000 }] } }), IDS)).toEqual([]);
  });

  it("ignores forgeries: another program, another account as authority, another program's authority, no account", () => {
    const forged: FakeIx[] = [
      { ...accepted, programId: key() },
      { ...accepted, accounts: [customer] },
      { ...accepted, accounts: [customer, ...accepted.accounts] },
      { ...accepted, accounts: listingAccepted.accounts },
      { ...accepted, accounts: [] },
      { ...accepted, data: accepted.data.slice(8) }, // no event tag
    ];
    expect(parseEvents(txWith([forged]), IDS)).toEqual([]);
    expect(parseEvents(txWith([[...forged, accepted]]), IDS).map((e) => e.event_index)).toEqual([forged.length]);
  });

  it("refuses a response without inner instructions instead of reporting no events", () => {
    const tx = txWith([[accepted]]);
    tx.meta!.innerInstructions = null;
    expect(() => parseEvents(tx, IDS)).toThrow(/no inner instructions/);
  });

  it("refuses events it cannot fully decode (contract newer than the backend)", () => {
    const withData = (data: Uint8Array) => () => parseEvents(txWith([[{ ...accepted, data }]]), IDS);
    const unknown = Buffer.from(accepted.data);
    unknown[8] ^= 0xff;
    const badState = Buffer.from(accepted.data);
    badState[16 + 32 + 32] = 9;
    expect(withData(unknown)).toThrow(EventLayoutError);
    expect(withData(badState)).toThrow(/enum index 9/);
    expect(withData(Buffer.concat([accepted.data, Buffer.alloc(1)]))).toThrow(/trailing bytes/);
    expect(withData(accepted.data.slice(0, -1))).toThrow(/out of range/);
  });
});
