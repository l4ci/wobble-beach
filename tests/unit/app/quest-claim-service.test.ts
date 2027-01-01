import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuestService, type QuestCreditEvent } from '../../../src/app/quest-service';
import { activateQuests } from '../../../src/profile/quest-model';
import { newProfileStats } from '../../../src/profile/model';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { ProfileStats } from '../../../src/config/types';
import type { QuestCaptureInput, QuestMatchResult, QuestState } from '../../../src/config/quests';
import type { SaveResult } from '../../../src/storage/repository';

// #1408: a match finishes a quest; the gold is paid by the claim, through the service's save queue.
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const T0 = Date.parse('2026-11-09T12:00:00Z');
const DAY = 86400000;
const QID = 'p:daily:x:A';

function fixture() {
  let now = T0;
  const state = activateQuests(undefined, { profileId: 'p', now, zone: 'Europe/Berlin', inventory, intentional: false }).state;
  // Every other quest is claimed already (the shape of quest-service.test.ts), so only the first daily one is in play.
  for (const q of [...state.daily.quests, ...state.weekly.quests]) {
    q.progress = q.target;
    q.receipt = `quest:${q.id}`;
    if (q.typeId === 'W01') q.distinct = Array.from({ length: q.target }, (_, n) => `2026-11-${String(9 + n).padStart(2, '0')}`);
    if (q.typeId === 'W02') q.distinct = ['Blau', 'Rot', 'Grün'].slice(0, q.target);
    if (q.typeId === 'W03') q.distinct = ['0', '1', '2'].slice(0, q.target);
  }
  Object.assign(state.daily.quests[0]!, { typeId: 'D02', target: 20, gold: 5, progress: 0, params: {}, distinct: [], receipt: undefined });
  const stats: Record<string, ProfileStats> = { p: { ...newProfileStats(), gold: 100, quests: state } };
  const persisted: Record<string, ProfileStats> = {};
  const save = vi.fn(async (id: string, st: ProfileStats): Promise<SaveResult> => { persisted[id] = structuredClone(st); return { ok: true }; });
  const events: QuestCreditEvent[] = [];
  const service = createQuestService({
    getStats: id => stats[id], inventory: () => inventory, activeProfileId: () => 'p', now: () => now,
    zone: () => 'Europe/Berlin', saveStats: save, reportSave: () => {},
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
  });
  service.subscribe(event => { if (event) events.push(event); });
  return { service, stats, persisted, events, save, id: state.daily.quests[0]!.id, time: (value: number) => { now = value; } };
}
const start: QuestCaptureInput = {
  matchId: 'm1', profileId: 'p', side: 1,
  rules: { mode: 'bot', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 2,
};
const result: QuestMatchResult = { endKind: 'normal', winner: 1, setScores: [[15, 9], [10, 15], [10, 15]], touches: [1, 30], smashes: [0, 5] };

async function finishQuest(f: ReturnType<typeof fixture>): Promise<void> {
  await f.service.activate('p', false);
  f.service.start([start]);
  await vi.runOnlyPendingTimersAsync();
  await f.service.settle(result);
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('quest claim service (#1408)', () => {
  it('finishes a quest in a match without paying, and announces the gold as ready', async () => {
    const f = fixture();
    await finishQuest(f);
    const q = (f.persisted.p!.quests as QuestState).daily.quests[0]!;
    expect(q.progress).toBe(20);
    expect(q.receipt).toBeUndefined();
    expect(f.persisted.p!.gold).toBe(100);
    // It is the only daily quest of this board: the day's bonus (#3256) is ready with it.
    expect(f.events).toEqual([{ kind: 'ready', profileId: 'p', gold: 35, instanceIds: [f.id, f.id.replace(/\w$/, 'Z')], typeIds: ['D02'] }]);
  });

  it('pays the claim once, durably, and confirms it', async () => {
    const f = fixture();
    await finishQuest(f);
    expect(await f.service.claim('p', f.id)).toBe(5);
    expect(f.persisted.p!.gold).toBe(105);
    expect(f.persisted.p!.goldEarned).toBe(5);
    expect((f.persisted.p!.quests as QuestState).daily.quests[0]!.receipt).toBe(`quest:${f.id}`);
    expect(f.events.at(-1)).toEqual({ kind: 'credit', profileId: 'p', gold: 5, instanceIds: [f.id], typeIds: ['D02'] });
    expect(await f.service.claim('p', f.id)).toBe(0);
    expect(f.persisted.p!.gold).toBe(105);
  });

  it('unpaid: stores and saves the claim exactly as before but adds no gold (the server booked it, #1346)', async () => {
    const f = fixture();
    await finishQuest(f);
    expect(await f.service.claim('p', f.id, { unpaid: true })).toBe(5);
    expect(f.persisted.p!.gold, 'expected gold 100').toBe(100);
    expect(f.persisted.p!.goldEarned ?? 0).toBe(0);
    expect((f.persisted.p!.quests as QuestState).daily.quests[0]!.receipt).toBe(`quest:${f.id}`);
    expect(await f.service.claim('p', f.id, { unpaid: true })).toBe(0);
  });

  // #1408 review: the claim resolves with the gold only once its save went through, so achievements are announced after a durable claim.
  it('resolves 0 while the claim is not saved, and confirms the gold once the retry saves it', async () => {
    const f = fixture();
    await finishQuest(f);
    f.save.mockResolvedValueOnce({ ok: false, reason: 'local' });
    expect(await f.service.claim('p', f.id)).toBe(0);
    expect(f.service.view('p').status).toBe('error');
    expect(f.events.some(e => e.kind === 'credit')).toBe(false);
    await f.service.retry('p');
    expect(f.persisted.p!.gold).toBe(105);
    expect(f.events.filter(e => e.kind === 'credit')).toEqual([{ kind: 'credit', profileId: 'p', gold: 5, instanceIds: [f.id], typeIds: ['D02'] }]);
    expect(await f.service.claim('p', f.id)).toBe(0);
  });

  it('pays nothing for a press after the reset and shows no error', async () => {
    const f = fixture();
    await finishQuest(f);
    f.time(T0 + DAY);
    expect(await f.service.claim('p', f.id)).toBe(0);
    expect(f.stats.p!.gold).toBe(100);
    expect(f.service.view('p').status).toBe('saved');
    expect(f.service.view('p').state!.daily.quests.some(q => q.id === f.id)).toBe(false);
  });

  it('pays nothing for an unfinished or unknown quest', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    expect(await f.service.claim('p', f.id)).toBe(0);
    expect(await f.service.claim('p', QID)).toBe(0);
    expect(f.stats.p!.gold).toBe(100);
  });
});
