import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { freshDb, seed } from "./db.ts";

// Runs the same supabase/tests/*.test.sql files that `supabase test db` runs in CI, on PGlite with a
// pgTAP subset (tests/pgtap-shim.sql) and Supabase stand-ins (tests/supabase-stub.sql).
const dir = join(import.meta.dirname, "..", "supabase", "tests");
const shim = readFileSync(join(import.meta.dirname, "pgtap-shim.sql"), "utf8");

describe("supabase/tests on PGlite", () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".test.sql")).sort()) {
    it(file, async () => {
      const db = await freshDb();
      await seed(db); // CI runs the tests after `supabase db reset`, which applies the seed
      await db.exec(shim);
      const sql = readFileSync(join(dir, file), "utf8")
        .replace(/^create extension if not exists pgtap.*$/m, "")
        .replace(/^select \* from finish\(\);\s*rollback;\s*$/m, "");
      await db.exec(sql);
      const failures = (await db.query<{ finish: string }>("select * from finish()")).rows.map((r) => r.finish);
      const ran = (await db.query<{ n: number }>("select count(*)::int as n from tap.results")).rows[0].n;
      await db.exec("rollback");
      expect(failures).toEqual([]);
      expect(ran).toBeGreaterThan(0);
    }, 60_000);
  }
});

describe("seed.sql", () => {
  it("applies on top of the migrations and projects a funded demo order", async () => {
    const db = await freshDb();
    await seed(db);
    const rows = (await db.query<{ state: string; customer_profile_id: string }>("select state::text, customer_profile_id from orders")).rows;
    expect(rows).toEqual([{ state: "funded", customer_profile_id: "10000000-0000-4000-8000-000000000001" }]);
    const listings = (await db.query<{ title: string }>("select title from listings")).rows;
    expect(listings).toEqual([{ title: "Grocery pickup (demo)" }]);
  }, 60_000);
});

describe("function privileges", () => {
  // Supabase grants EXECUTE on every new public function to clients by default, so a migration that
  // forgets to revoke it exposes a security definer function. New entries here need a reason.
  it("clients can call only the row level security helpers", async () => {
    const db = await freshDb();
    const callable = async (role: string) => (await db.query<{ f: string }>(
      `select proname as f from pg_proc where pronamespace = 'public'::regnamespace and has_function_privilege($1, oid, 'execute') order by 1`, [role])).rows.map((r) => r.f);
    expect(await callable("anon")).toEqual([]);
    expect(await callable("authenticated")).toEqual([
      "can_message", "can_upload_evidence", "is_case_mediator", "is_case_mediator_path", "is_order_party", "is_order_party_path", "is_staff",
    ]);
  }, 60_000);
});
