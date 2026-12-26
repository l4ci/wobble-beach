import type { AccountSaveView } from '../ui/contracts/account';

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
/**
 * Shortest time between two timer-driven refreshes. A refresh is one poll plus at most one push, so one tab sends at most
 * 24 save requests a minute even when something writes the save every second: well below the 60/min per-session budget (#1655).
 * A single write after a quiet gap still pushes after 300 ms; refreshes started directly (sign-in, a choice) are not delayed.
 */
export const AUTO_REFRESH_GAP_MS = 5_000;
export const DEFAULT_RETRY_AFTER_MS = 60_000;

export interface ScheduleState {
  /** Id of the one live timer; 0 when none is pending. A fired timer with another id is stale. */
  timerId: number; dueAt: number;
  /** Last id handed out. It only goes up, so a replaced timer that is still pending never matches a later live id. */
  lastTimerId: number;
  failures: number; backoffUntil: number;
  /** End of the last wait the server asked for (429). The browser coming online ends every other wait, never this one. */
  askedUntil: number;
  /** The idle poll stopped because the tab is hidden; `resume` restarts it. */
  idlePaused: boolean;
  /** A deferred reload already has its follow poll scheduled. */
  followPolling: boolean;
  /** When the last timer-driven refresh was due; the next one waits `AUTO_REFRESH_GAP_MS` after it. */
  lastFiredAt: number;
}
export const initSchedule = (): ScheduleState => ({ timerId: 0, dueAt: 0, lastTimerId: 0, failures: 0, backoffUntil: 0, askedUntil: 0, idlePaused: false, followPolling: false, lastFiredAt: Number.NEGATIVE_INFINITY });

export interface ScheduleEffect { k: 'schedule'; id: number; delayMs: number }

/**
 * An earlier request replaces a pending later timer (local writes must not wait for the idle interval); a backoff window is never undercut.
 * A hidden tab with nothing to push stops the idle poll; local writes and retries of a pending push still run.
 * No timer is due sooner than `AUTO_REFRESH_GAP_MS` after the last one that fired.
 */
export function arm(s: ScheduleState, a: { ms: number; now: number; hidden: boolean; pendingPush: boolean }): { state: ScheduleState; effects: ScheduleEffect[] } {
  if (a.ms === IDLE_MS && a.hidden && !a.pendingPush) return { state: { ...s, idlePaused: true }, effects: [] };
  const due = Math.max(a.now + a.ms, s.backoffUntil, s.lastFiredAt + AUTO_REFRESH_GAP_MS);
  if (s.timerId && s.dueAt <= due) return { state: s, effects: [] };
  const id = s.lastTimerId + 1;
  return { state: { ...s, timerId: id, lastTimerId: id, dueAt: due }, effects: [{ k: 'schedule', id, delayMs: due - a.now }] };
}
/** The timer `id` fired. Only the live timer refreshes. */
export function fire(s: ScheduleState, id: number): { state: ScheduleState; refresh: boolean } {
  if (id !== s.timerId) return { state: s, refresh: false };
  return { state: { ...s, timerId: 0, lastFiredAt: s.dueAt }, refresh: true };
}
/** The tab is visible again: a stopped idle poll continues at once. */
export function resume(s: ScheduleState): { state: ScheduleState; armNow: boolean } {
  return s.idlePaused ? { state: { ...s, idlePaused: false }, armNow: true } : { state: s, armNow: false };
}
/** A refresh ended. A failure opens a backoff window and drops any earlier timer; a success clears it. */
export function settle(s: ScheduleState, r: { failed: boolean; retryAfterMs: number | null; now: number }): ScheduleState {
  if (!r.failed) return { ...s, failures: 0, backoffUntil: 0, askedUntil: 0 };
  const failures = s.failures + 1;
  const wait = r.retryAfterMs ?? Math.min(IDLE_MS * 2 ** failures, MAX_BACKOFF_MS);
  const until = r.now + wait, askedUntil = r.retryAfterMs === null ? s.askedUntil : until;
  // A refresh the player started can fail inside a wait the server asked for: that wait still counts.
  return { ...s, failures, backoffUntil: Math.max(until, askedUntil), askedUntil, timerId: 0 };
}
/** The browser is online again: a wait that came from failures is over (`refresh`), except for what is left of one the server asked for (`arm`). */
export function online(s: ScheduleState, now: number): { state: ScheduleState; next: 'refresh' | 'arm' | null } {
  if (!s.failures) return { state: s, next: null };
  return { state: { ...s, backoffUntil: s.askedUntil }, next: s.askedUntil > now ? 'arm' : 'refresh' };
}
/** A foreign scope change waits for the tab to be idle: poll until a reload is allowed. */
export function followWait(s: ScheduleState, canReloadNow: boolean): { state: ScheduleState; reload: boolean; pollInMs: number | null } {
  if (canReloadNow) return { state: s, reload: true, pollInMs: null };
  if (s.followPolling) return { state: s, reload: false, pollInMs: null };
  return { state: { ...s, followPolling: true }, reload: false, pollInMs: FOLLOW_POLL_MS };
}
/** The follow poll fired and may be scheduled again. */
export const followPolled = (s: ScheduleState): ScheduleState => ({ ...s, followPolling: false });

/**
 * The status a failed refresh leaves behind. `local` is a failed local commit; `api` carries the HTTP status and the
 * reply's error code. A save route answers 403 only for a refused `origin` or `csrf` (the account guard): connecting the
 * device cannot fix that, so it is a failed sync with a retry, not `device-bound`.
 */
export function refreshFailureStatus(f: { kind: 'local' } | { kind: 'api'; status: number; code?: string } | { kind: 'other' }): AccountSaveView['status'] {
  if (f.kind === 'local') return 'local-error';
  if (f.kind === 'other') return 'error';
  switch (f.status) {
    case 410: return 'disabled';
    // A conflict status always carries its two saves; a bare 409 that a re-read did not settle is a failed sync.
    case 409: return 'error';
    case 401: return 'signed-out';
    case 403: return f.code === 'origin' || f.code === 'csrf' ? 'error' : 'device-bound';
    case 429: return 'rate-limited';
    default: return 'error';
  }
}

