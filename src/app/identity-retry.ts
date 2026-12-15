import type { Identity } from './identity';

/** Waits between identity retries after a failed boot read (#2520); the last one repeats until the server answers. */
export const IDENTITY_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

export interface IdentityRetryDeps {
  identity: Pick<Identity, 'view' | 'refresh' | 'onChange'>;
  now(): number;
  /** Runs `fn` once after `ms`; returns its cancel. */
  schedule(ms: number, fn: () => void): () => void;
  /** Calls `fn` when the browser goes online or the page becomes visible; returns the unsubscribe. */
  wake(fn: () => void): () => void;
}

/**
 * No answer from the server about the session: rate limit, server unavailable, network error or the deadline. A 410 this
 * device did not apply (`cloudGone`) is an answer: asking again gets 410 again.
 */
const failed = (v: IdentityRetryDeps['identity']['view']): boolean =>
  !v.cloudGone && (v.status === 'error' || v.status === 'unavailable' || v.status === 'rate-limited');

/**
 * After a boot read of the identity that got no answer (#2520), reads it again by itself: with backoff, never before the
 * server's `Retry-After`, and at once when the browser goes online or the page becomes visible. A refused read charges no
 * budget on the server, so a retry after `Retry-After` starts in a fresh window. Ends at the first answer, its own or one
 * another path got (a refresh from the account screen, a sign-in): a session runs the normal identity change (the failed
 * reads before it announced nothing), a 401 the usual sign-out. Never two reads at once: a wake, the timer or another
 * path's read in flight leave one request.
 */
export function retryIdentity(d: IdentityRetryDeps): void {
  const { identity } = d;
  if (!failed(identity.view)) return;
  let step = 0, notBefore = 0, running = false, done = false, cancel: (() => void) | null = null;
  function arm(): void {
    const v = identity.view;
    const retryAfter = v.status === 'rate-limited' ? v.retryAfterMs ?? 0 : 0;
    notBefore = d.now() + retryAfter;
    cancel = d.schedule(Math.max(retryAfter, IDENTITY_RETRY_MS[Math.min(step++, IDENTITY_RETRY_MS.length - 1)]!), () => { cancel = null; void attempt(true); });
  }
  function stop(): void { done = true; cancel?.(); cancel = null; stopWake(); stopWatch(); }
  /** After a read, ours or another path's: still no answer sets one timer from this answer; an answer ends the retry. */
  function settle(): void {
    if (done) return;
    if (!failed(identity.view)) { stop(); return; }
    // Every failed answer sets the wait again: another path's 429 may name a later Retry-After than the pending timer.
    cancel?.(); cancel = null; arm();
  }
  // The timer waited at least the Retry-After, so only a wake checks `notBefore`: a timer that fires a little early (or a
  // clock that stepped back) still reads, instead of leaving no timer at all.
  async function attempt(timer: boolean): Promise<void> {
    if (done || running || identity.view.busy || (!timer && d.now() < notBefore)) return;
    cancel?.(); cancel = null; running = true;
    try { await identity.refresh(); } finally { running = false; }
    settle();
  }
  const stopWake = d.wake(() => { void attempt(false); });
  // Another path's read: settle once it is over (ours settles in `attempt`).
  const stopWatch = identity.onChange(() => { if (!running && !identity.view.busy) settle(); });
  arm();
}

/**
 * Whether the last finished identity read got no answer (#2520): false until the first read ends, true after a 429, 503 or
 * network error, false after any answer (a session, a 401, a 410). A read in flight keeps the last result, so a retry does
 * not flicker it.
 */
export function noAnswer(identity: Pick<Identity, 'view' | 'onChange'>): () => boolean {
  let last = false;
  identity.onChange(() => { if (!identity.view.busy) last = failed(identity.view); });
  return () => last;
}

/** The browser's wake signals: `online`, and `visibilitychange` to visible. */
export function browserWake(fn: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const visible = (): void => { if (!document.hidden) fn(); };
  window.addEventListener('online', fn);
  document.addEventListener('visibilitychange', visible);
  return () => { window.removeEventListener('online', fn); document.removeEventListener('visibilitychange', visible); };
}
