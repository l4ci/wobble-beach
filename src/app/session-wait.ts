export interface SessionWaitDeps {
  /**
   * The device holds an account: its stored data belongs to one, so the profile on screen is an account's before the server has
   * said who plays. False for a signed-out player and for a build without accounts.
   */
  expected(): boolean;
  /** How many requests have settled who plays, answered or not (`AccountService.sessionRead().count`). */
  reads(): number;
  /** Calls `fn` on every change of the account view; returns the unsubscribe. */
  onChange(fn: () => void): () => void;
}

/**
 * The account session a match start may wait for (#2671). After a page load the profile comes from local storage, but the
 * session comes from the first session read. A start in between has no account yet. The returned function gives the wait
 * for that read: it resolves when the read has answered or failed and never rejects. It gives null when there is nothing to
 * wait for: no account on the device, or the read is over. The caller bounds the wait.
 */
export function createSessionWait(d: SessionWaitDeps): () => Promise<void> | null {
  let pending: Promise<void> | null = null;
  return () => {
    if (!d.expected() || d.reads() > 0) return null;
    pending ??= new Promise<void>(resolve => {
      const off = d.onChange(() => {
        if (d.reads() === 0) return;
        off(); pending = null; resolve();
      });
    });
    return pending;
  };
}
