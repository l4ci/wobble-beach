export const POOL_END_TIMEOUT_MS = 5_000;

/**
 * Stop intake and flush first (`app.close()` runs the onClose hooks, among them the final room-metrics flush that marks
 * the run closed), then close the pool. Fastify runs onClose hooks newest first, so a hook that ends the pool would run
 * before the metrics hook; ending the pool here, after `close()` resolved, cannot. The pool close is bounded: pg-pool
 * waits for every checked-out client, and a stuck one must not hold the process.
 */
export async function shutdown(app: { close(): Promise<unknown> }, pool: { end(): Promise<void> }, poolEndMs = POOL_END_TIMEOUT_MS): Promise<void> {
  try { await app.close(); }
  finally {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([pool.end(), new Promise<void>(resolve => { timer = setTimeout(resolve, poolEndMs); })]);
    } finally { if (timer) clearTimeout(timer); }
  }
}
