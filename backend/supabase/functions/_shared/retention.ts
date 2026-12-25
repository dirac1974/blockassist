export interface RetentionStore {
  processDeletions(): Promise<{ failed: number; pending: number }>;
  orphanFiles(limit: number): Promise<string[]>;
  removeFiles(paths: string[]): Promise<void>;
}

// Processes pending account deletions, then removes evidence files that no row refers to (which
// includes the files of the accounts just deleted). Files left after a failure are found next run.
export async function runRetention(
  store: RetentionStore,
  opts: { batch?: number; maxBatches?: number } = {},
): Promise<{ failed: number; pending: number; files: number }> {
  const batch = opts.batch ?? 100;
  const deletions = await store.processDeletions();
  let files = 0;
  for (let i = 0; i < (opts.maxBatches ?? 20); i++) {
    const paths = await store.orphanFiles(batch);
    if (paths.length > 0) await store.removeFiles(paths);
    files += paths.length;
    if (paths.length < batch) break;
  }
  return { ...deletions, files };
}
