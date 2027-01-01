import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuestService, type QuestCreditEvent } from '../../../src/app/quest-service';
import { activateQuests, claimQuest } from '../../../src/profile/quest-model';
import { DAILY_BONUS_GOLD, dailyBonus } from '../../../src/profile/quest-catalogue';
import { newProfileStats } from '../../../src/profile/model';
import { parseQuestState } from '../../../src/storage/quest-codec';
import { mergeTabStats } from '../../../src/storage/tab-merge';
import { goalClaims, goalsMark, type GoalClaimPorts } from '../../../src/ui/components/goal-claims';
import type { Profile, ProfileStats } from '../../../src/config/types';
import type { QuestState } from '../../../src/config/quests';
import type { SaveResult } from '../../../src/storage/repository';

// #3256: 30 gold once per day and profile for finishing all three daily quests, claimed as a quest is.
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const T0 = Date.parse('2026-11-09T12:00:00Z'), DAY = 86400000;
const BONUS = 'p:daily:2026-11-09:Z';

/** The boards of T0 with the first `done` daily quests finished and paid; the weekly ones untouched. */
function board(done = 3): QuestState {
  const state = activateQuests(undefined, { profileId: 'p', now: T0, zone: 'UTC', inventory, intentional: false }).state;
  state.daily.quests.forEach((q, i) => { if (i < done) { q.progress = q.target; q.receipt = `quest:${q.id}`; } });
  return state;
}
function fixture(done = 3) {
  let now = T0, ok = true;
  const stats: Record<string, ProfileStats> = { p: { ...newProfileStats(), gold: 100, quests: board(done) } };
  const events: QuestCreditEvent[] = [];
  const service = createQuestService({
    getStats: id => stats[id], inventory: () => inventory, activeProfileId: () => 'p', now: () => now, zone: () => 'UTC',
    saveStats: async (): Promise<SaveResult> => (ok ? { ok: true } : { ok: false, reason: 'local' }), reportSave: () => {},
    schedule: (ms, run) => { const timer = setTimeout(run, ms); return () => clearTimeout(timer); },
  });
  service.subscribe(event => { if (event) events.push(event); });
  return { service, stats, events, time: (v: number) => { now = v; }, saves: (v: boolean) => { ok = v; } };
}
const ports = (f: ReturnType<typeof fixture>): GoalClaimPorts => ({ session: { stats: f.stats }, query: { features: { quests: true, progression: false } as GoalClaimPorts['query']['features'] }, quests: f.service, now: () => T0 });
const profile = { id: 'p', inventory: [] } as unknown as Profile;
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe('daily bonus (#3256)', () => {
  it('waits for all three daily quests, then pays 30 gold once', () => {
    expect(claimQuest(board(2), BONUS, T0).gold).toBe(0);
    const first = claimQuest(board(), BONUS, T0);
    expect(first.gold).toBe(DAILY_BONUS_GOLD);
    expect(first.state.daily.bonus).toBe(`quest:${BONUS}`);
    expect(claimQuest(first.state, BONUS, T0).gold).toBe(0);
  });
  it('pays nothing after the reset', () => {
    expect(claimQuest(board(), BONUS, T0 + DAY).gold).toBe(0);
  });
  it('keeps the receipt through an activation of the same day and drops it with the day', () => {
    const paid = claimQuest(board(), BONUS, T0).state;
    const input = { profileId: 'p', zone: 'UTC', inventory, intentional: false };
    expect(activateQuests(paid, { ...input, now: T0 + 1000 }).state.daily.bonus).toBe(`quest:${BONUS}`);
    expect(activateQuests(paid, { ...input, now: T0 + DAY }).state.daily.bonus).toBeUndefined();
  });
  it('reads a saved receipt back and refuses any other one', () => {
    const paid = claimQuest(board(), BONUS, T0).state;
    expect(parseQuestState(structuredClone(paid))?.daily.bonus).toBe(`quest:${BONUS}`);
    expect(parseQuestState({ ...paid, daily: { ...paid.daily, bonus: 'quest:other' } })).toBeNull();
  });
  it('pays a double press once and announces the paid gold', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    const gold = await Promise.all([f.service.claim('p', BONUS), f.service.claim('p', BONUS)]);
    expect(gold).toEqual([DAILY_BONUS_GOLD, 0]);
    expect(f.stats.p!.gold).toBe(100 + DAILY_BONUS_GOLD);
    expect(f.events).toEqual([{ kind: 'credit', profileId: 'p', gold: DAILY_BONUS_GOLD, instanceIds: [BONUS], typeIds: [] }]);
  });
  it('stores the receipt without gold when the server booked it', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    await f.service.claim('p', BONUS, { unpaid: true });
    expect(f.stats.p!.gold).toBe(100);
    expect(dailyBonus((f.stats.p!.quests as QuestState).daily)!.claimable).toBe(false);
  });
  it('shows as saving until the save succeeds, then as done', async () => {
    const f = fixture();
    const state = f.stats.p!.quests as QuestState;
    for (const q of state.weekly.quests) { q.progress = q.target; q.receipt = `quest:${q.id}`; if (q.typeId === 'W01') q.distinct = Array.from({ length: q.target }, (_, n) => `2026-11-${String(9 + n).padStart(2, '0')}`); if (q.typeId === 'W02') q.distinct = inventory.colors.slice(0, q.target); if (q.typeId === 'W03') q.distinct = ['0', '1', '2'].slice(0, q.target); }
    await f.service.activate('p', false);
    expect(goalClaims(ports(f), profile)).toMatchObject({ daily: 1, weekly: 0 });
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'gold', n: 1 });
    f.saves(false);
    await f.service.claim('p', BONUS);
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'saving' });
    f.saves(true);
    await f.service.retry('p');
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'done' });
    expect(f.stats.p!.gold).toBe(100 + DAILY_BONUS_GOLD);
  });
  it('counts once when two tabs claimed it', () => {
    const base = { ...newProfileStats(), gold: 100, goldEarned: 0, quests: board() };
    const claimed = (): ProfileStats => ({ ...base, gold: 130, goldEarned: 30, quests: claimQuest(board(), BONUS, T0).state });
    const both = mergeTabStats(base, claimed(), claimed());
    expect([both.gold, both.goldEarned]).toEqual([130, 30]);
    // A tab that did not see the claim keeps the other one's receipt.
    const one = mergeTabStats(base, { ...base, quests: board() }, claimed());
    expect([(one.quests as QuestState).daily.bonus, one.gold]).toEqual([`quest:${BONUS}`, 130]);
    const other = mergeTabStats(base, claimed(), { ...base, quests: board() });
    expect([(other.quests as QuestState).daily.bonus, other.gold]).toEqual([`quest:${BONUS}`, 130]);
  });
});
