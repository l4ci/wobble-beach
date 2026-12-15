import type { Identity } from './identity';

/** Waits between identity retries after a failed boot read (#2520); the last one repeats until the server answers. */
export const IDENTITY_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

export interface IdentityRetryDeps {
  identity: Pick<Identity, 'view' | 'refresh' | 'onChange' | 'sessionRead'>;
  now(): number;
  /** Runs `fn` once after `ms`; returns its cancel. */
  schedule(ms: number, fn: () => void): () => void;
  /** Calls `fn` when the browser goes online or the page becomes visible; returns the unsubscribe. */
  wake(fn: () => void): () => void;
}

/**
 * After a boot read of the identity that got no answer (#2520), reads it again by itself: with backoff, never before the
 * server's `Retry-After`, and at once when the browser goes online or the page becomes visible. A refused read charges no
 * budget on the server, so a retry after `Retry-After` starts in a fresh window. Only a request that settles who plays counts
 * (`sessionRead`): its own read, or another path's (a refresh from the account screen, a confirmed sign-in, a sign-out).
 * A known session ends the retry: a session runs the normal identity change (the failed reads before it announced nothing),
 * a 401 the usual sign-out. Sign-in steps that leave the session open (mail sent, a wrong code) change nothing. Never two
 * reads at once: a wake, the timer or another request in flight leave one request.
 */
export function retryIdentity(d: IdentityRetryDeps): void {
  const { identity } = d;
  if (!identity.sessionRead().failed) return;
  let step = 0, notBefore = 0, running = false, done = false, cancel: (() => void) | null = null;
  let seen = identity.sessionRead().count;
  /** One timer from the last failed read; `advance` moves the backoff a step, only for a new failed read. */
  function arm(advance: boolean): void {
    const retryAfter = identity.sessionRead().retryAfterMs ?? 0;
    if (advance) notBefore = d.now() + retryAfter;
    const wait = IDENTITY_RETRY_MS[Math.min(advance ? step++ : Math.max(step - 1, 0), IDENTITY_RETRY_MS.length - 1)]!;
    cancel = d.schedule(Math.max(notBefore - d.now(), wait), () => { cancel = null; void attempt(true); });
  }
  function stop(): void { done = true; cancel?.(); cancel = null; stopWake(); stopWatch(); }
  /** After a request: a known session ends the retry; a new failed read sets one timer from it; anything else keeps the timer. */
  function settle(): void {
    if (done) return;
    const r = identity.sessionRead();
    if (!r.failed) { stop(); return; }
    if (r.count !== seen) { seen = r.count; cancel?.(); cancel = null; arm(true); }
    else if (!cancel) arm(false);
  }
  // The timer waited at least the Retry-After, so only a wake checks `notBefore`: a timer that fires a little early (or a
  // clock that stepped back) still reads, instead of leaving no timer at all.
  async function attempt(timer: boolean): Promise<void> {
    if (done || running || (!timer && d.now() < notBefore)) return;
    // Another request in flight: its end settles (a sign-in step that settles nothing keeps or sets the timer again).
    if (identity.view.busy) return;
    cancel?.(); cancel = null; running = true;
    try { await identity.refresh(); } finally { running = false; }
    settle();
  }
  const stopWake = d.wake(() => { void attempt(false); });
  // Another path's request: settle once it is over (ours settles in `attempt`).
  const stopWatch = identity.onChange(() => { if (!running && !identity.view.busy) settle(); });
  arm(true);
}

/**
 * Whether the last request that settled who plays was a session read that got no answer (#2520): false until the first
 * read ends, true after a 429, 503 or network error, false once the session is known (a session, a 401, a 410). Sign-in
 * steps that leave the session open change nothing, and neither does a read in flight.
 */
export function noAnswer(identity: Pick<Identity, 'sessionRead'>): () => boolean {
  return () => identity.sessionRead().failed;
}

/** The browser's wake signals: `online`, and `visibilitychange` to visible. */
export function browserWake(fn: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const visible = (): void => { if (!document.hidden) fn(); };
  window.addEventListener('online', fn);
  document.addEventListener('visibilitychange', visible);
  return () => { window.removeEventListener('online', fn); document.removeEventListener('visibilitychange', visible); };
}
