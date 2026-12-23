import { describe, expect, it } from "vitest";
import { type RetentionStore, runRetention } from "../supabase/functions/_shared/retention.ts";

class FakeStore implements RetentionStore {
  log: string[] = [];
  constructor(public files: string[], private removeError?: Error) {}
  async processDeletions() {
    this.log.push("deletions");
    return { failed: 0, pending: 1 };
  }
  async orphanFiles(limit: number) {
    return this.files.slice(0, limit);
  }
  async removeFiles(paths: string[]) {
    if (this.removeError) throw this.removeError;
    this.log.push(`remove ${paths.length}`);
    this.files = this.files.filter((f) => !paths.includes(f));
  }
}

describe("runRetention (S7, S9)", () => {
  it("processes deletions first, then removes every orphan in batches", async () => {
    const s = new FakeStore(["a", "b", "c", "d", "e"]);
    expect(await runRetention(s, { batch: 2 })).toEqual({ failed: 0, pending: 1, files: 5 });
    expect(s.log).toEqual(["deletions", "remove 2", "remove 2", "remove 1"]);
  });
  it("does not call the storage API when there is nothing to remove", async () => {
    const s = new FakeStore([]);
    expect((await runRetention(s)).files).toBe(0);
    expect(s.log).toEqual(["deletions"]);
  });
  it("is bounded per run", async () => {
    const s = new FakeStore(["a", "b", "c"]);
    await runRetention(s, { batch: 1, maxBatches: 2 });
    expect(s.files).toEqual(["c"]);
  });
  it("reports a storage failure; the files stay listed for the next run", async () => {
    const s = new FakeStore(["a"], new Error("storage down"));
    await expect(runRetention(s)).rejects.toThrow("storage down");
    expect(s.files).toEqual(["a"]);
  });
});
