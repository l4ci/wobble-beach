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

/** Docker kills the container after `stop_grace_period` (30 s in deploy/docker-compose.yml). Force the exit earlier with a clear log line. */
export const SHUTDOWN_DEADLINE_MS = 20_000;

/**
 * Runs `shutdown` and exits: 0 on success, 1 on failure. If the graceful close takes longer than `deadlineMs` (a socket or
 * request that never ends), the process exits 1 anyway. The timer is unref'd, so it never keeps a finished process alive.
 */
export function shutdownAndExit(
  app: { close(): Promise<unknown> },
  pool: { end(): Promise<void> },
  exit: (code: number) => void,
  deadlineMs = SHUTDOWN_DEADLINE_MS,
  log: (msg: string, err?: unknown) => void = (msg, err) => { if (err === undefined) console.error(msg); else console.error(msg, err); },
): void {
  const timer = setTimeout(() => { log(`shutdown exceeded ${deadlineMs} ms, forcing exit`); exit(1); }, deadlineMs);
  timer.unref();
  shutdown(app, pool).then(
    () => { clearTimeout(timer); exit(0); },
    (e: unknown) => { clearTimeout(timer); log('shutdown failed', e); exit(1); },
  );
}
