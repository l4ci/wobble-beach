import { describe, expect, it } from 'vitest';
import { arm, candidatesFor, fire, FOLLOW_POLL_MS, followPolled, followWait, IDLE_MS, initSchedule, MAX_BACKOFF_MS, refreshFailureStatus, resume, settle } from '../../../src/app/account-schedule';
import type { LocalCapture } from '../../../src/storage/account-repository';
import type { AccountSaveCandidates } from '../../../packages/shared/src/protocol';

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

describe('account schedule: fire and resume', () => {
  it('only the live timer refreshes', () => {
    const live = arm(initSchedule(), { ms: 100, now: 0, ...visible }).state;
    expect(fire(live, 7)).toEqual({ state: live, refresh: false });
    const due = fire(live, 1);
    expect(due.refresh).toBe(true);
    expect(due.state.timerId).toBe(0);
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
    [{ kind: 'api' as const, status: 409 }, 'conflict'],
    [{ kind: 'api' as const, status: 401 }, 'signed-out'],
    [{ kind: 'api' as const, status: 403 }, 'device-bound'],
    [{ kind: 'api' as const, status: 429 }, 'rate-limited'],
    [{ kind: 'api' as const, status: 500 }, 'error'],
  ])('%j gives %s', (failure, status) => { expect(refreshFailureStatus(failure)).toBe(status); });
});

describe('account schedule: candidates', () => {
  const col = (n: string) => ({ n } as never);
  const local = { collection: col('local') } as unknown as LocalCapture;
  const remote = (account: boolean) => ({ account: account ? { collection: col('account'), revision: 2 } : null, device: { collection: col('device'), revision: 1, linked: true } }) as unknown as AccountSaveCandidates;
  it('lists local, device and account in that order', () => {
    expect(candidatesFor(remote(true), local, []).map(c => c.source)).toEqual(['local', 'device', 'account']);
  });
  it('omits a missing account copy and appends local conflicts with their id', () => {
    const list = candidatesFor(remote(false), local, [{ id: 'c1', collection: col('old') }]);
    expect(list.map(c => c.source)).toEqual(['local', 'device', 'local']);
    expect(list[2]).toMatchObject({ localId: 'c1' });
  });
});
