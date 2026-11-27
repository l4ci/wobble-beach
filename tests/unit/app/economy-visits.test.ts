import { describe, expect, it, vi } from 'vitest';
import type { QuestState } from '../../../src/config/quests';
import { calendarAt } from '../../../src/profile/quest-calendar';
import type { AccountReply } from '../../../src/app/account-request';
import { createEconomyVisits } from '../../../src/app/economy-visits';

const DAY = 86_400_000, START = Date.UTC(2026, 10, 19, 12);
const state = (now: number, zone = 'UTC'): QuestState => {
  const cal = calendarAt(now, zone);
  return { schemaVersion: 1, settlementSequence: 0, zone, archived: [],
    daily: { kind: 'daily', catalogueVersion: 1, key: cal.day, quests: [] },
    weekly: { kind: 'weekly', catalogueVersion: 1, key: cal.week, quests: [] } };
};

/** In-memory read state and a clock: no store, request adapter, credentials or server. */
function rig(over: { schedule?: boolean; guarded?: boolean; live?: boolean } = {}) {
  let now = START, accountId: string | null = 'a', offline = false;
  let guarded = over.guarded ?? true, live = over.live ?? true;
  let quests: QuestState | null | undefined = state(START - DAY);
  const timers: { ms: number; run(): void }[] = [];
  const events: string[] = [];
  const sendVisit = vi.fn(async (id: string): Promise<AccountReply> => { events.push(`visit:${id}`); return { kind: 'ok', status: 204, body: null }; });
  const read = vi.fn(async (id: string) => { events.push(`read:${id}`); });
  const scheduler = createEconomyVisits({
    accountId: () => accountId, offline: () => offline, guarded: () => guarded, live: () => live,
    quests: () => quests, now: () => now, zone: () => 'UTC', read, sendVisit,
    stale: q => { const cal = calendarAt(now, q?.zone ?? 'UTC'); return !!q && (q.daily.key < cal.day || q.weekly.key < cal.week); },
    ...(over.schedule === false ? {} : { schedule: (ms: number, run: () => void) => { timers.push({ ms, run }); } }),
  });
  return { scheduler, sendVisit, read, events, timers, advance: (ms: number) => { now += ms; },
    account: (id: string | null) => { accountId = id; }, offline: (value: boolean) => { offline = value; },
    guarded: (value: boolean) => { guarded = value; }, live: (value: boolean) => { live = value; },
    quests: (q: QuestState | null | undefined) => { quests = q; },
    async tick() { const timer = timers.shift()!, reads = read.mock.calls.length; now += timer.ms; timer.run(); await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(reads + 1)); },
  };
}

describe('economy visit scheduler', () => {
  it('uses the exact backoff and stops at six visits per account, profile and day', async () => {
    const r = rig();
    await r.scheduler.visit('p1');
    const waits: number[] = [];
    while (r.timers.length) { waits.push(r.timers[0]!.ms); await r.tick(); }
    expect(waits).toEqual([30_000, 60_000, 120_000, 300_000, 600_000]);
    expect(r.sendVisit).toHaveBeenCalledTimes(6);
    r.advance(3_600_000);
    await r.scheduler.visit('p1');
    await r.scheduler.refresh('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(6);
    await r.scheduler.visit('p2');
    expect(r.sendVisit).toHaveBeenCalledTimes(7);
    r.account('b'); await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(8);
    r.account('a'); r.advance(DAY); await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(9);
  });

  it('joins concurrent activations, then stops on current periods until the next day', async () => {
    const r = rig();
    r.read.mockImplementation(async () => { r.quests(state(START)); });
    await Promise.all([r.scheduler.visit('p1'), r.scheduler.visit('p1'), r.scheduler.visit('p1')]);
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
    await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
    expect(r.timers).toEqual([]);
    r.advance(DAY); await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
  });

  it.each([429, 503])('a %s visit waits at least 30 seconds and needs another trigger', async status => {
    const r = rig();
    r.quests(null);
    r.sendVisit.mockResolvedValue({ kind: 'failed', status, body: null, retryAfterMs: null });
    await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
    await r.scheduler.refresh('p1');
    r.advance(29_999); await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
    r.advance(1); await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
    expect(r.timers).toEqual([]);
  });

  it('keeps an offline activation owed even if the next read shows current periods', async () => {
    const r = rig();
    r.quests(state(START)); r.offline(true);
    await r.scheduler.visit('p1');
    expect(r.sendVisit).not.toHaveBeenCalled();
    r.offline(false);
    await r.scheduler.refresh('p1');
    expect(r.events).toEqual(['read:p1', 'read:p1', 'visit:p1', 'read:p1']);
    await r.scheduler.refresh('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
  });

  it('a lost visit stays owed and still obeys the backoff', async () => {
    const r = rig(); r.quests(state(START));
    r.sendVisit.mockResolvedValueOnce({ kind: 'failed', status: 0, body: null, retryAfterMs: null });
    await r.scheduler.visit('p1');
    await r.scheduler.refresh('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(1);
    r.advance(30_000); await r.scheduler.refresh('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
    await r.scheduler.refresh('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
  });

  it('a fresh read showing a past daily or weekly period visits then reads again', async () => {
    for (const period of ['daily', 'weekly'] as const) {
      const r = rig();
      const q = state(START); q[period].key = '2026-11-01'; r.quests(q);
      await r.scheduler.refresh('p1');
      expect(r.events).toEqual(['read:p1', 'visit:p1', 'read:p1']);
      expect(r.timers.map(t => t.ms)).toEqual([30_000]);
    }
  });

  it('discovers a live profile before visiting when the initial guard was off', async () => {
    const r = rig({ guarded: false, live: false });
    r.read.mockImplementation(async id => { r.events.push(`read:${id}`); r.guarded(true); r.live(true); });
    await r.scheduler.visit('p1');
    expect(r.events).toEqual(['read:p1', 'visit:p1', 'read:p1']);
  });

  it('a guest or a local profile sends no visit', async () => {
    const r = rig({ guarded: false, live: false });
    await r.scheduler.visit('p1');
    r.account(null); r.guarded(true);
    await r.scheduler.visit('p1');
    expect(r.sendVisit).not.toHaveBeenCalled();
  });

  it('stops a pending timer after a read shows current periods', async () => {
    const r = rig();
    await r.scheduler.visit('p1');
    r.advance(30_000); r.quests(state(START));
    await r.scheduler.visit('p1');
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
    await r.tick();
    expect(r.sendVisit).toHaveBeenCalledTimes(2);
    expect(r.timers).toEqual([]);
  });

  it('without a schedule, later activations still obey the wait and daily cap', async () => {
    const r = rig({ schedule: false });
    for (let i = 0; i < 8; i++) { await r.scheduler.visit('p1'); r.advance(600_000); }
    expect(r.sendVisit).toHaveBeenCalledTimes(6);
    expect(r.timers).toEqual([]);
  });
});
