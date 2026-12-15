import type { Identity } from './identity';

/** Waits between identity retries after a failed boot read (#2520); the last one repeats until the server answers. */
export const IDENTITY_RETRY_MS = [5_000, 15_000, 30_000, 60_000] as const;

export interface IdentityRetryDeps {
  identity: Pick<Identity, 'view' | 'refresh'>;
  now(): number;
  /** Runs `fn` once after `ms`; returns its cancel. */
  schedule(ms: number, fn: () => void): () => void;
  /** Calls `fn` when the browser goes online or the page becomes visible; returns the unsubscribe. */
  wake(fn: () => void): () => void;
}

/** No answer from the server about the session: rate limit, server unavailable, network error or the deadline. */
const failed = (identity: IdentityRetryDeps['identity']): boolean => {
  const s = identity.view.status;
  return s === 'error' || s === 'unavailable' || s === 'rate-limited';
};

/**
 * After a boot read of the identity that got no answer (#2520), reads it again by itself: with backoff, never before the
 * server's `Retry-After`, and at once when the browser goes online or the page becomes visible. A refused read charges no
 * budget on the server, so a retry after `Retry-After` starts in a fresh window. Ends at the first answer: a session runs
 * the normal identity change (the failed reads before it announced nothing), a 401 the usual sign-out.
 */
export function retryIdentity(d: IdentityRetryDeps): void {
  if (!failed(d.identity)) return;
  let step = 0, notBefore = 0, running = false, cancel: (() => void) | null = null;
  function arm(): void {
    const v = d.identity.view;
    const retryAfter = v.status === 'rate-limited' ? v.retryAfterMs ?? 0 : 0;
    notBefore = d.now() + retryAfter;
    cancel = d.schedule(Math.max(retryAfter, IDENTITY_RETRY_MS[Math.min(step++, IDENTITY_RETRY_MS.length - 1)]!), () => { cancel = null; void attempt(); });
  }
  async function attempt(): Promise<void> {
    if (running || d.now() < notBefore) return;
    cancel?.(); cancel = null; running = true;
    try { await d.identity.refresh(); } finally { running = false; }
    if (failed(d.identity)) arm(); else stopWake();
  }
  const stopWake = d.wake(() => { void attempt(); });
  arm();
}

/** The browser's wake signals: `online`, and `visibilitychange` to visible. */
export function browserWake(fn: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const visible = (): void => { if (!document.hidden) fn(); };
  window.addEventListener('online', fn);
  document.addEventListener('visibilitychange', visible);
  return () => { window.removeEventListener('online', fn); document.removeEventListener('visibilitychange', visible); };
}
