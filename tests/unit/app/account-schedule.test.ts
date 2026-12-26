import { describe, expect, it } from 'vitest';
import { arm, AUTO_REFRESH_GAP_MS, fire, FOLLOW_POLL_MS, followPolled, followWait, IDLE_MS, initSchedule, MAX_BACKOFF_MS, online, refreshFailureStatus, resume, settle } from '../../../src/app/account-schedule';

const visible = { hidden: false, pendingPush: false };

describe('account schedule: arm', () => {
  it('schedules the first timer at now + ms', () => {
    const r = arm(initSchedule(), { ms: IDLE_MS, now: 1000, ...visible });
    expect(r.effects).toEqual([{ k: 'schedule', id: 1, delayMs: IDLE_MS }]);
    expect(r.state).toMatchObject({ timerId: 1, dueAt: 1000 + IDLE_MS });
  });
  it('keeps an earlier pending timer', () => {
    const first = arm(initSchedule(), { ms: 300, now: 0, ...visible }).state;
    const second = arm(first, { ms: IDLE_MS, now: 0, ...visible });
    expect(second.effects).toEqual([]);
    expect(second.state).toBe(first);
  });
  it('replaces a later pending timer with an earlier request', () => {
    const first = arm(initSchedule(), { ms: IDLE_MS, now: 0, ...visible }).state;
    const second = arm(first, { ms: 300, now: 0, ...visible });
    expect(second.effects).toEqual([{ k: 'schedule', id: 2, delayMs: 300 }]);
    expect(second.state.dueAt).toBe(300);
  });
  it('never undercuts a backoff window', () => {
    const failed = settle(initSchedule(), { failed: true, retryAfterMs: 60_000, now: 0 });
    const r = arm(failed, { ms: 0, now: 10, ...visible });
    expect(r.effects).toEqual([{ k: 'schedule', id: 1, delayMs: 60_000 - 10 }]);
  });
  it('a hidden tab with nothing to push stops the idle poll', () => {
    const r = arm(initSchedule(), { ms: IDLE_MS, now: 0, hidden: true, pendingPush: false });
    expect(r).toEqual({ state: { ...initSchedule(), idlePaused: true }, effects: [] });
  });
  it('a hidden tab still runs a pending push and a local write', () => {
    expect(arm(initSchedule(), { ms: IDLE_MS, now: 0, hidden: true, pendingPush: true }).effects).toHaveLength(1);
    expect(arm(initSchedule(), { ms: 300, now: 0, hidden: true, pendingPush: false }).effects).toHaveLength(1);
  });
});

describe('account schedule: per-session budget (#1655)', () => {
  /** Runs the timers in time order; each fired timer is one refresh (poll, plus a push when dirty). */
  function simulate(writesEveryMs: number, minutes: number): number[] {
    let s = initSchedule(); const fired: number[] = []; let timers: { at: number; id: number }[] = [];
    const run = (ms: number, now: number) => { const r = arm(s, { ms, now, ...visible }); s = r.state; for (const fx of r.effects) timers.push({ at: now + fx.delayMs, id: fx.id }); };
    run(IDLE_MS, 0);
    for (let now = 0; now <= minutes * 60_000; now += 100) {
      if (now % writesEveryMs === 0) run(300, now);
      for (const t of timers.filter(t => t.at <= now)) {
        timers = timers.filter(x => x !== t);
        const due = fire(s, t.id); s = due.state;
        if (due.refresh) { fired.push(now); s = settle(s, { failed: false, retryAfterMs: null, now }); run(IDLE_MS, now); }
      }
    }
    return fired;
  }
  it('a save write every second starts at most one refresh per gap, so one session stays far below 60 requests a minute', () => {
    const fired = simulate(1_000, 3);
    // Two requests per refresh at most (poll and push): 12 refreshes a minute are 24 requests.
    expect(Math.max(...[0, 1, 2].map(m => fired.filter(t => t >= m * 60_000 && t < (m + 1) * 60_000).length))).toBeLessThanOrEqual(60_000 / AUTO_REFRESH_GAP_MS);
    expect(fired.slice(1).every((t, i) => t - fired[i]! >= AUTO_REFRESH_GAP_MS)).toBe(true);
  });
  it('a single write after a quiet minute still pushes within 300 ms', () => {
    const r = arm({ ...initSchedule(), lastFiredAt: 0 }, { ms: 300, now: 60_000, ...visible });
    expect(r.effects).toEqual([{ k: 'schedule', id: 1, delayMs: 300 }]);
  });
});

describe('account schedule: fire and resume', () => {
  it('only the live timer refreshes', () => {
    const live = arm(initSchedule(), { ms: 100, now: 0, ...visible }).state;
    expect(fire(live, 7)).toEqual({ state: live, refresh: false });
    const due = fire(live, 1);
    expect(due.refresh).toBe(true);
    expect(due.state.timerId).toBe(0);
  });
  it('a replaced timer never refreshes inside a 429 backoff after the live timer fired', () => {
    const idle = arm(initSchedule(), { ms: IDLE_MS, now: 0, ...visible });
    const write = arm(idle.state, { ms: 300, now: 100, ...visible });
    const [stale] = idle.effects, [live] = write.effects;
    const fired = fire(write.state, live!.id);
    expect(fired.refresh).toBe(true);
    const failed = settle(fired.state, { failed: true, retryAfterMs: 60_000, now: 400 });
    const rearmed = arm(failed, { ms: IDLE_MS, now: 400, ...visible });
    expect(rearmed.effects[0]!.delayMs).toBe(60_000);
    // t = 15 s: the replaced idle timer fires, 45 s inside the backoff window.
    expect(fire(rearmed.state, stale!.id).refresh).toBe(false);
  });
  it('a replaced timer never refreshes before the planned due time of a re-armed timer', () => {
    const idle = arm(initSchedule(), { ms: IDLE_MS, now: 0, ...visible });
    const write = arm(idle.state, { ms: 300, now: 100, ...visible });
    const fired = fire(write.state, write.effects[0]!.id);
    const rearmed = arm(settle(fired.state, { failed: false, retryAfterMs: null, now: 500 }), { ms: IDLE_MS, now: 500, ...visible });
    expect(fire(rearmed.state, idle.effects[0]!.id).refresh).toBe(false);
  });
  it('resume restarts a stopped idle poll once', () => {
    const stopped = arm(initSchedule(), { ms: IDLE_MS, now: 0, hidden: true, pendingPush: false }).state;
    const first = resume(stopped);
    expect(first).toEqual({ state: { ...stopped, idlePaused: false }, armNow: true });
    expect(resume(first.state).armNow).toBe(false);
  });
});

describe('account schedule: settle', () => {
  it('doubles the wait with each failure up to the maximum', () => {
    let s = initSchedule();
    const waits: number[] = [];
    for (let i = 0; i < 7; i++) { s = settle(s, { failed: true, retryAfterMs: null, now: 0 }); waits.push(s.backoffUntil); }
    expect(waits).toEqual([IDLE_MS * 2, IDLE_MS * 4, IDLE_MS * 8, IDLE_MS * 16, MAX_BACKOFF_MS, MAX_BACKOFF_MS, MAX_BACKOFF_MS]);
    expect(s.failures).toBe(7);
  });
  it('uses the server wait for a rate limit and drops the pending timer', () => {
    const pending = arm(initSchedule(), { ms: 100, now: 0, ...visible }).state;
    const s = settle(pending, { failed: true, retryAfterMs: 90_000, now: 500 });
    expect(s).toMatchObject({ backoffUntil: 90_500, timerId: 0, failures: 1 });
  });
  it('a success clears the failures and the backoff', () => {
    const failed = settle(initSchedule(), { failed: true, retryAfterMs: null, now: 0 });
    expect(settle(failed, { failed: false, retryAfterMs: null, now: 5 })).toMatchObject({ failures: 0, backoffUntil: 0 });
  });
});

describe('account schedule: online again', () => {
  const failed = (retryAfterMs: number | null, s = initSchedule(), now = 0) => settle(s, { failed: true, retryAfterMs, now });
  it('ends a wait that came from failures', () => {
    expect(online(failed(null), 10)).toMatchObject({ state: { backoffUntil: 0 }, next: 'refresh' });
  });
  it('does nothing without a failure', () => {
    expect(online(initSchedule(), 10)).toEqual({ state: initSchedule(), next: null });
  });
  it('falls back to the wait the server asked for, and refreshes once that is over', () => {
    const s = { ...failed(60_000), backoffUntil: 300_000 };
    expect(failed(null, failed(90_000), 1_000).backoffUntil).toBe(90_000);
    expect(online(s, 2_000)).toMatchObject({ state: { backoffUntil: 60_000 }, next: 'arm' });
    expect(online(s, 60_000)).toMatchObject({ next: 'refresh' });
  });
});

describe('account schedule: follow', () => {
  it('reloads at once when idle', () => {
    expect(followWait(initSchedule(), true)).toEqual({ state: initSchedule(), reload: true, pollInMs: null });
  });
  it('polls once while a reload has to wait, and again after the poll ran', () => {
    const first = followWait(initSchedule(), false);
    expect(first).toMatchObject({ reload: false, pollInMs: FOLLOW_POLL_MS });
    expect(followWait(first.state, false).pollInMs).toBeNull();
    expect(followWait(followPolled(first.state), false).pollInMs).toBe(FOLLOW_POLL_MS);
  });
});

describe('account schedule: refresh failure status', () => {
  it.each([
    [{ kind: 'local' as const }, 'local-error'],
    [{ kind: 'other' as const }, 'error'],
    [{ kind: 'api' as const, status: 410 }, 'disabled'],
    [{ kind: 'api' as const, status: 409 }, 'error'],
    [{ kind: 'api' as const, status: 401 }, 'signed-out'],
    [{ kind: 'api' as const, status: 403 }, 'device-bound'],
    [{ kind: 'api' as const, status: 403, code: 'origin' }, 'error'],
    [{ kind: 'api' as const, status: 403, code: 'csrf' }, 'error'],
    [{ kind: 'api' as const, status: 403, code: 'forbidden' }, 'device-bound'],
    [{ kind: 'api' as const, status: 429 }, 'rate-limited'],
    [{ kind: 'api' as const, status: 500 }, 'error'],
  ])('%j gives %s', (failure, status) => { expect(refreshFailureStatus(failure)).toBe(status); });
});

