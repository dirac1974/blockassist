import { describe, expect, it } from "vitest";
import { asUser, freshDb } from "./db.ts";

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const BOB = "00000000-0000-4000-8000-0000000000b2";
const PDA = "So11111111111111111111111111111111111111112";
const H = "ab".repeat(32);

describe("listing_details (MOBILE-008)", async () => {
  const db = await freshDb();
  await db.exec(`insert into public.profiles (id) values ('${ALICE}'), ('${BOB}')`);

  it("lets a signed-in user insert their own row and everyone signed in read it", async () => {
    await asUser(db, ALICE, (q) =>
      q(`insert into public.listing_details (listing_pda, terms_hash, details) values ($1, $2, '{"v":1}')`, [PDA, H]),
    );
    const rows = await asUser(db, BOB, (q) => q(`select listing_pda, lister_profile_id from public.listing_details`));
    expect(rows).toEqual([{ listing_pda: PDA, lister_profile_id: ALICE }]);
  });

  it("refuses rows for someone else and anon access", async () => {
    await expect(
      asUser(db, BOB, (q) =>
        q(`insert into public.listing_details (listing_pda, lister_profile_id, terms_hash, details) values ($1, $2, $3, '{}')`, [
          "Stake11111111111111111111111111111111111111",
          ALICE,
          H,
        ]),
      ),
    ).rejects.toThrow();
    await expect(asUser(db, null, (q) => q(`select * from public.listing_details`))).rejects.toThrow();
  });

  it("refuses details for a listing the mirror attributes to another profile", async () => {
    const other = "Vote111111111111111111111111111111111111111";
    await db.exec(`insert into public.listings (listing_pda, listing_id, lister_wallet, lister_profile_id, state, last_slot, last_signature)
      values ('${other}', '${H}', '${other}', '${ALICE}', 'open', 1, 'sig')`);
    await expect(
      asUser(db, BOB, (q) => q(`insert into public.listing_details (listing_pda, terms_hash, details) values ($1, $2, '{}')`, [other, H])),
    ).rejects.toThrow();
  });
});
