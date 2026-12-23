import { describe, expect, it } from "vitest";
import { Keypair } from "@solana/web3.js";
import { EVENT_ENUMS, EVENT_LAYOUTS, parseEvents } from "../supabase/functions/_shared/events.ts";
import { decodeEscrowAccount, decodeListingAccount } from "../supabase/functions/_shared/accounts.ts";
import { DEFAULT_PROGRAM_IDS as IDS, type ProgramName } from "../supabase/functions/_shared/programs.ts";
import { emitCpi, encodeAccount, enumName, fieldsOf, IDLS, txWith, type Values, variantsOf } from "./idl.ts";

// The backend must follow contracts/idl/*.json. If a test here fails after a contract change, update
// EVENT_LAYOUTS (events.ts), accounts.ts and the SQL projection.
const PROGRAMS = Object.keys(IDS) as ProgramName[];
const snake = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase();

// A distinct value per field, as the encoder takes it and as the backend should report it.
function samples(program: ProgramName, struct: string): { input: Values; decoded: Values } {
  const input: Values = {};
  const decoded: Values = {};
  fieldsOf(program, struct).forEach((f, i) => {
    const set = (v: unknown, out: unknown = v) => {
      input[f.name] = v;
      decoded[f.name] = out;
    };
    const en = enumName(f.type);
    if (f.type === "pubkey") set(Keypair.generate().publicKey.toBase58());
    else if (f.type === "bool") set(true);
    else if (f.type === "string") set(`text ${i}`);
    else if (f.type === "u8") set(BigInt(i + 1), i + 1);
    else if (f.type === "u64") set(18_000_000_000_000_000_000n + BigInt(i), `${18_000_000_000_000_000_000n + BigInt(i)}`);
    else if (f.type === "i64") set(1_765_000_000n + BigInt(i), 1_765_000_000 + i);
    else if (en) {
      const v = variantsOf(program, en);
      set(v[(i + 1) % v.length], snake(v[(i + 1) % v.length]));
    } else set(Buffer.alloc(32, i + 1), Buffer.alloc(32, i + 1).toString("hex"));
  });
  return { input, decoded };
}

describe.each(PROGRAMS)("%s matches contracts/idl", (program) => {
  it("has the program address of the IDL", () => {
    expect(IDS[program]).toBe(IDLS[program].address);
  });

  it("has a decoder for every event, and no others", () => {
    expect(Object.keys(EVENT_LAYOUTS[program]).sort()).toEqual(IDLS[program].events.map((e) => e.name).sort());
  });

  it.each(IDLS[program].events.map((e) => e.name))("%s: same fields; a real emit_cpi! instruction round-trips", (name) => {
    const idlFields = fieldsOf(program, name).map((f) => [
      f.name,
      typeof f.type === "string" ? f.type : enumName(f.type) ?? "bytes32",
    ]);
    expect(EVENT_LAYOUTS[program][name]).toEqual(idlFields);
    const { input, decoded } = samples(program, name);
    expect(parseEvents(txWith([[emitCpi(program, name, input)]]), IDS)).toEqual([{ program, name, data: decoded, event_index: 0 }]);
  });
});

describe("enums and accounts match contracts/idl", () => {
  it.each([["escrow", "EscrowState"], ["escrow", "FinalizeMode"], ["marketplace", "ListingState"]] as const)("%s %s", (program, name) => {
    expect(EVENT_ENUMS[name]).toEqual(variantsOf(program, name).map(snake));
  });

  it("Escrow account", () => {
    const { input, decoded } = samples("escrow", "Escrow");
    expect(decoded).toMatchObject(decodeEscrowAccount(encodeAccount("escrow", "Escrow", input)));
  });

  it("Listing account", () => {
    const { input, decoded } = samples("marketplace", "Listing");
    const data = encodeAccount("marketplace", "Listing", input);
    expect(decoded).toMatchObject(decodeListingAccount(data));
    expect(() => decodeEscrowAccount(data)).toThrow(/not a Escrow/);
  });
});
