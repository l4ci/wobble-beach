/**
 * Batching writer for a telemetry queue: at most one write in flight, and a flush during
 * a write joins it instead of starting a second. `take` snapshots the batch synchronously at the flush call (null: nothing
 * to write, resolves true); `persist` runs a microtask later, so state it reads itself is as fresh as at that point.
 * Queue and watermark stay with the caller: `commit` runs after a stored batch, `fail` after a failed one.
 */
export function createBatchWriter<B, A extends unknown[] = []>(spec: {
  take(...args: A): B | null;
  persist(batch: B): Promise<unknown>;
  commit(batch: B): void;
  fail?(): void;
}): (...args: A) => Promise<boolean> {
  let writing: Promise<boolean> | null = null;
  return (...args) => {
    if (writing) return writing;
    const batch = spec.take(...args);
    if (batch === null) return Promise.resolve(true);
    writing = Promise.resolve().then(async () => {
      try {
        await spec.persist(batch);
        spec.commit(batch); return true;
      } catch {
        spec.fail?.(); return false;
      } finally { writing = null; }
    });
    return writing;
  };
}

/** `work`, or null when `ms` pass first; the timer never outlives the race. */
export async function withinMs<T>(work: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([work, new Promise<null>(resolve => { timer = setTimeout(() => resolve(null), ms); })]); }
  finally { if (timer) clearTimeout(timer); }
}
