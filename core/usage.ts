export type UsageEntry = {
  flow: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMs?: number;
  error?: string;
};

/** Persists one model call (see db/repo.ts); optional so core stays testable without a DB. */
export type UsageRecorder = (entry: UsageEntry) => Promise<void>;

export async function recordUsage(recorder: UsageRecorder | undefined, entry: UsageEntry): Promise<void> {
  if (!recorder) return;
  try {
    await recorder(entry);
  } catch {
    // usage logging never breaks a run
  }
}
