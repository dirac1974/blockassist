import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "..", "supabase");

export async function freshDb(): Promise<PGlite> {
  const db = new PGlite();
  await db.exec(readFileSync(join(import.meta.dirname, "supabase-stub.sql"), "utf8"));
  const dir = join(root, "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) {
    try {
      await db.exec(readFileSync(join(dir, f), "utf8"));
    } catch (e) {
      throw new Error(`${f}: ${(e as Error).message}`);
    }
  }
  return db;
}

export async function seed(db: PGlite): Promise<void> {
  await db.exec(readFileSync(join(root, "seed.sql"), "utf8"));
}

// Run fn as a signed-in user (role authenticated + JWT claims), rolled back afterwards.
export async function asUser<T>(db: PGlite, sub: string | null, fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const claims = sub ? JSON.stringify({ sub, role: "authenticated" }) : "{}";
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [claims]);
    await tx.exec(sub ? "set local role authenticated" : "set local role anon");
    return fn(async (sql, params) => (await tx.query<Record<string, unknown>>(sql, params)).rows);
  });
}
