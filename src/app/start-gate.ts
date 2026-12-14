/** What a start does once its wait settles. A superseded start runs neither `run` nor `failed`. */
export interface StartWait<T> {
  run(value: T): void;
  /** The load failed while the start still counts: say so or end the attempt. Absent: nothing happens. */
  failed?(error: unknown): void;
  /** The start no longer counts once its wait settled (`isCurrent` false), whether the load succeeded or failed. */
  superseded?(): void;
}

/**
 * The one wait before a match start (#2203): the session facade's view, parts and ticket waits and the online service's
 * code, parts and certificate wait. One staleness rule: once `until` settles the start goes ahead only while `isCurrent()`
 * still holds. `null`: nothing to wait for, decided at once (synchronously).
 */
export function startGate(isCurrent: () => boolean) {
  return <T>(until: Promise<T> | null, w: StartWait<T | null>): void => {
    const settle = (go: () => void): void => { if (isCurrent()) go(); else w.superseded?.(); };
    if (until === null) { settle(() => w.run(null)); return; }
    void until.then(value => settle(() => w.run(value)), (error: unknown) => settle(() => w.failed?.(error)));
  };
}
