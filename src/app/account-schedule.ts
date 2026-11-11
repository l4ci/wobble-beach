import type { AccountSaveCandidates } from '../../packages/shared/src/protocol';
import type { LocalCapture } from '../storage/account-repository';
import type { AccountSaveCandidate, AccountSaveView } from '../ui/contracts/account';

/**
 * The timing rules of the account cloud as pure transitions. Nothing here reads a clock or starts a timer:
 * the caller passes `now` in and runs the returned `schedule` effect through its own injected scheduler.
 * What to read, push or adopt stays in `account-cloud.ts`.
 */

/** Poll while a deferred reload waits for the tab to be idle. */
export const FOLLOW_POLL_MS = 1_000;
/**
 * Idle poll of a visible tab: another device's change shows up within 15 s. ~4 requests/min per tab, so several tabs stay far below the 60/min session limit.
 * Most polls are revision-only (`accountSavesPoll`) and carry no collections. A hidden tab with nothing to push does not poll; `resume()` polls once when it is visible again.
 */
export const IDLE_MS = 15_000, MAX_BACKOFF_MS = 300_000;
export const DEFAULT_RETRY_AFTER_MS = 60_000;

export interface ScheduleState {
  /** Id of the one live timer; 0 when none is pending. A fired timer with another id is stale. */
  timerId: number; dueAt: number;
  failures: number; backoffUntil: number;
  /** The idle poll stopped because the tab is hidden; `resume` restarts it. */
  idlePaused: boolean;
  /** A deferred reload already has its follow poll scheduled. */
  followPolling: boolean;
}
export const initSchedule = (): ScheduleState => ({ timerId: 0, dueAt: 0, failures: 0, backoffUntil: 0, idlePaused: false, followPolling: false });

export interface ScheduleEffect { k: 'schedule'; id: number; delayMs: number }

/**
 * An earlier request replaces a pending later timer (local writes must not wait for the idle interval); a backoff window is never undercut.
 * A hidden tab with nothing to push stops the idle poll; local writes and retries of a pending push still run.
 */
export function arm(s: ScheduleState, a: { ms: number; now: number; hidden: boolean; pendingPush: boolean }): { state: ScheduleState; effects: ScheduleEffect[] } {
  if (a.ms === IDLE_MS && a.hidden && !a.pendingPush) return { state: { ...s, idlePaused: true }, effects: [] };
  const due = Math.max(a.now + a.ms, s.backoffUntil);
  if (s.timerId && s.dueAt <= due) return { state: s, effects: [] };
  const id = s.timerId + 1;
  return { state: { ...s, timerId: id, dueAt: due }, effects: [{ k: 'schedule', id, delayMs: due - a.now }] };
}
/** The timer `id` fired. Only the live timer refreshes. */
export function fire(s: ScheduleState, id: number): { state: ScheduleState; refresh: boolean } {
  if (id !== s.timerId) return { state: s, refresh: false };
  return { state: { ...s, timerId: 0 }, refresh: true };
}
/** The tab is visible again: a stopped idle poll continues at once. */
export function resume(s: ScheduleState): { state: ScheduleState; armNow: boolean } {
  return s.idlePaused ? { state: { ...s, idlePaused: false }, armNow: true } : { state: s, armNow: false };
}
/** A refresh ended. A failure opens a backoff window and drops any earlier timer; a success clears it. */
export function settle(s: ScheduleState, r: { failed: boolean; retryAfterMs: number | null; now: number }): ScheduleState {
  if (!r.failed) return { ...s, failures: 0, backoffUntil: 0 };
  const failures = s.failures + 1;
  const wait = r.retryAfterMs ?? Math.min(IDLE_MS * 2 ** failures, MAX_BACKOFF_MS);
  return { ...s, failures, backoffUntil: r.now + wait, timerId: 0 };
}
/** A foreign scope change waits for the tab to be idle: poll until a reload is allowed. */
export function followWait(s: ScheduleState, canReloadNow: boolean): { state: ScheduleState; reload: boolean; pollInMs: number | null } {
  if (canReloadNow) return { state: s, reload: true, pollInMs: null };
  if (s.followPolling) return { state: s, reload: false, pollInMs: null };
  return { state: { ...s, followPolling: true }, reload: false, pollInMs: FOLLOW_POLL_MS };
}
/** The follow poll fired and may be scheduled again. */
export const followPolled = (s: ScheduleState): ScheduleState => ({ ...s, followPolling: false });

/** The status a failed refresh leaves behind. `local` is a failed local commit; `api` carries the HTTP status. */
export function refreshFailureStatus(f: { kind: 'local' } | { kind: 'api'; status: number } | { kind: 'other' }): AccountSaveView['status'] {
  if (f.kind === 'local') return 'local-error';
  if (f.kind === 'other') return 'error';
  switch (f.status) {
    case 410: return 'disabled';
    case 409: return 'conflict';
    case 401: return 'signed-out';
    case 403: return 'device-bound';
    case 429: return 'rate-limited';
    default: return 'error';
  }
}

/** The choices shown to the user: this device's data, the device's cloud copy, the account copy, then older local conflicts. */
export function candidatesFor(remote: AccountSaveCandidates, local: LocalCapture, conflicts: readonly { id: string; collection: AccountSaveCandidate['collection'] }[]): AccountSaveCandidate[] {
  return [
    { source: 'local', collection: local.collection },
    { source: 'device', collection: remote.device.collection },
    ...(remote.account ? [{ source: 'account' as const, collection: remote.account.collection }] : []),
    ...conflicts.map(c => ({ source: 'local' as const, localId: c.id, collection: c.collection })),
  ];
}
