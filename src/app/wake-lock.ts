/** Keeps the screen on while it is wanted and the page shows (#2892): a locked phone would miss its match. A browser without the API, or one that refuses, changes nothing. */
export function createWakeLock(page: Pick<Document, 'visibilityState'>, lock: Pick<WakeLock, 'request'> | undefined): { want(on: boolean): void } {
  let wanted = false, held: Pick<WakeLockSentinel, 'release' | 'released'> | null = null, asking = false;
  function follow(): void {
    if (held?.released) held = null;   // the browser lets go when the page hides
    if (!wanted) { void held?.release().catch(() => {}); held = null; return; }
    if (held || asking || !lock || page.visibilityState !== 'visible') return;
    asking = true;
    lock.request('screen').then(got => { held = got; }, () => {}).finally(() => { asking = false; if (!wanted) follow(); });
  }
  return { want(on) { wanted = on; follow(); } };
}
