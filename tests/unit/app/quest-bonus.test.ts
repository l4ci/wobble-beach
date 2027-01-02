import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuestService, type QuestCreditEvent } from '../../../src/app/quest-service';
import { activateQuests, claimQuest } from '../../../src/profile/quest-model';
import { BONUS_GOLD, DAILY_SLOTS, LEGACY_WEEKLY_SLOTS, WEEKLY_SLOTS, isRunQuest, periodBonus } from '../../../src/profile/quest-catalogue';
import { newProfileStats } from '../../../src/profile/model';
import { parseQuestState } from '../../../src/storage/quest-codec';
import { mergeTabStats } from '../../../src/storage/tab-merge';
import { goalClaims, goalsMark, type GoalClaimPorts } from '../../../src/ui/components/goal-claims';
import type { Profile, ProfileStats } from '../../../src/config/types';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import type { SaveResult } from '../../../src/storage/repository';

// 30 gold once per day (#3256) and 200 once per week (#3320) and profile for finishing every quest of the list, claimed as a quest is.
const inventory = { colors: ['Blau', 'Rot', 'Grün'], items: ['bumps'], balls: ['ball:logo'] };
const T0 = Date.parse('2026-11-09T12:00:00Z'), DAY = 86400000;
const KINDS = [
  { kind: 'daily', count: 3, gold: 30, BONUS: 'p:daily:2026-11-09:Z', next: T0 + DAY },
  { kind: 'weekly', count: 5, gold: 200, BONUS: 'p:weekly:2026-11-09:Z', next: T0 + 7 * DAY },
] as const;

/** Finishes and pays a quest as the save codec accepts it. */
function finish(q: QuestInstance, paid = true): void {
  q.progress = q.target;
  if (paid) q.receipt = `quest:${q.id}`;
  if (q.typeId === 'W01') q.distinct = Array.from({ length: q.target }, (_, n) => `2026-11-${String(9 + n).padStart(2, '0')}`);
  if (q.typeId === 'W02') q.distinct = inventory.colors.slice(0, q.target);
  if (q.typeId === 'W03') q.distinct = ['0', '1', '2'].slice(0, q.target);
}
/** A period's board with its list left open. */
const fresh = (): QuestState => activateQuests(undefined, { profileId: 'p', now: T0, zone: 'UTC', inventory, intentional: false }).state;

const profile = { id: 'p', inventory: [] } as unknown as Profile;
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

describe.each(KINDS)('$kind bonus', ({ kind, count, gold: GOLD, BONUS, next }) => {
  /** The boards of T0 with the first `done` quests of the list finished and paid; the other list untouched. */
  function board(done: number = count): QuestState {
    const state = fresh();
    state[kind].quests.forEach((q, i) => { if (i < done) finish(q); });
    return state;
  }
  function fixture(done: number = count) {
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

  it('waits for every quest of the list, then pays once', () => {
    expect(claimQuest(board(count - 1), BONUS, T0).gold).toBe(0);
    const first = claimQuest(board(), BONUS, T0);
    expect([first.gold, BONUS_GOLD[kind]]).toEqual([GOLD, GOLD]);
    expect(first.state[kind].bonus).toBe(`quest:${BONUS}`);
    expect(claimQuest(first.state, BONUS, T0).gold).toBe(0);
  });
  it('pays nothing after the reset', () => {
    expect(claimQuest(board(), BONUS, next).gold).toBe(0);
  });
  it('keeps the receipt through an activation of the same period and drops it with the period', () => {
    const paid = claimQuest(board(), BONUS, T0).state;
    const input = { profileId: 'p', zone: 'UTC', inventory, intentional: false };
    // `ownClock`: a guest's boards follow the device clock.
    for (const ownClock of [false, true]) expect(activateQuests(paid, { ...input, ownClock, now: T0 + 1000 }).state[kind].bonus).toBe(`quest:${BONUS}`);
    expect(activateQuests(paid, { ...input, now: next }).state[kind].bonus).toBeUndefined();
  });
  it('reads a saved receipt back', () => {
    const paid = claimQuest(board(), BONUS, T0).state;
    expect(parseQuestState(structuredClone(paid))?.[kind].bonus).toBe(`quest:${BONUS}`);
  });
  it('pays a double press once and announces the paid gold', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    const gold = await Promise.all([f.service.claim('p', BONUS), f.service.claim('p', BONUS)]);
    expect(gold).toEqual([GOLD, 0]);
    expect(f.stats.p!.gold).toBe(100 + GOLD);
    expect(f.events).toEqual([{ kind: 'credit', profileId: 'p', gold: GOLD, instanceIds: [BONUS], typeIds: [] }]);
  });
  it('stores the receipt without gold when the server booked it', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    await f.service.claim('p', BONUS, { unpaid: true });
    expect(f.stats.p!.gold).toBe(100);
    expect(periodBonus((f.stats.p!.quests as QuestState)[kind])!.claimable).toBe(false);
  });
  it('shows as saving until the save succeeds, then as done', async () => {
    const f = fixture();
    const state = f.stats.p!.quests as QuestState;
    // Every other reward is paid, so only this bonus is left.
    const other = state[kind === 'daily' ? 'weekly' : 'daily'];
    for (const q of other.quests) finish(q);
    other.bonus = `quest:${periodBonus(other)!.id}`;
    await f.service.activate('p', false);
    expect(goalClaims(ports(f), profile)).toMatchObject({ daily: 0, weekly: 0, [kind]: 1 });
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'gold', n: 1 });
    f.saves(false);
    await f.service.claim('p', BONUS);
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'saving' });
    f.saves(true);
    await f.service.retry('p');
    expect(goalsMark(ports(f), profile)).toEqual({ kind: 'done' });
    expect(f.stats.p!.gold).toBe(100 + GOLD);
  });
  it('announces the gold the server booked when older progress on this device stores no receipt', async () => {
    const f = fixture(count - 1);
    await f.service.activate('p', false);
    await f.service.claim('p', BONUS, { unpaid: true, booked: GOLD });
    expect((f.stats.p!.quests as QuestState)[kind].bonus).toBeUndefined();
    expect(f.stats.p!.gold).toBe(100);
    expect(f.events).toEqual([{ kind: 'credit', profileId: 'p', gold: GOLD, instanceIds: [BONUS], typeIds: [] }]);
  });
  it('announces a booked claim once when this device stores the receipt', async () => {
    const f = fixture();
    await f.service.activate('p', false);
    await f.service.claim('p', BONUS, { unpaid: true, booked: GOLD });
    expect(f.events.filter(e => e.kind === 'credit')).toHaveLength(1);
  });
  it('is part of the message when the last quest becomes claimable', () => {
    let server = board(count - 1);
    const events: QuestCreditEvent[] = [];
    const service = createQuestService({
      getStats: () => undefined, inventory: () => inventory, activeProfileId: () => 'p', now: () => T0, zone: () => 'UTC',
      saveStats: async () => ({ ok: true }), reportSave: () => {}, schedule: () => () => {}, server: () => server,
    });
    service.subscribe(event => { if (event) events.push(event); });
    service.serverChanged('p');
    const next = board(count - 1), last = next[kind].quests.at(-1)!;
    finish(last, false);
    server = next;
    service.serverChanged('p');
    expect(events).toEqual([{ kind: 'ready', profileId: 'p', gold: last.gold + GOLD, instanceIds: [last.id, BONUS], typeIds: [last.typeId] }]);
  });
  it('counts once when two tabs claimed it', () => {
    const base = { ...newProfileStats(), gold: 100, goldEarned: 0, quests: board() };
    const claimed = (): ProfileStats => ({ ...base, gold: 100 + GOLD, goldEarned: GOLD, quests: claimQuest(board(), BONUS, T0).state });
    const both = mergeTabStats(base, claimed(), claimed());
    expect([both.gold, both.goldEarned]).toEqual([100 + GOLD, GOLD]);
    // A tab that did not see the claim keeps the other one's receipt.
    const one = mergeTabStats(base, { ...base, quests: board() }, claimed());
    expect([(one.quests as QuestState)[kind].bonus, one.gold]).toEqual([`quest:${BONUS}`, 100 + GOLD]);
    const other = mergeTabStats(base, claimed(), { ...base, quests: board() });
    expect([(other.quests as QuestState)[kind].bonus, other.gold]).toEqual([`quest:${BONUS}`, 100 + GOLD]);
  });
});

it('gives the two bonuses ids that no quest has', () => {
  const state = fresh(), ids = [state.daily, state.weekly].map(p => periodBonus(p)!.id);
  expect(ids).toEqual(KINDS.map(k => k.BONUS));
  expect([...DAILY_SLOTS, ...WEEKLY_SLOTS]).not.toContain('Z');
  expect([...state.daily.quests, ...state.weekly.quests].map(q => q.id)).not.toContain(ids[1]);
});

describe('bonus of the week (#3320)', () => {
  const WEEK = KINDS[1].BONUS;
  /** A finished and paid week without a Bonus Run quest, so a test can set its catalogue version. */
  const finished = (): QuestState => {
    const state = fresh();
    state.weekly.catalogueVersion = 1;
    for (const q of state.weekly.quests) {
      if (isRunQuest(q.typeId)) Object.assign(q, q.typeId === 'W16' ? { typeId: 'W04', target: 4 } : { typeId: 'W06', target: 5 });
      finish(q);
    }
    return state;
  };

  it('stays claimable on the later days of its week, whatever the day did', () => {
    const sunday = T0 + 6 * DAY;
    const later = activateQuests(finished(), { profileId: 'p', now: sunday, zone: 'UTC', inventory, intentional: false }).state;
    expect(later.daily.key).toBe('2026-11-15');
    const paid = claimQuest(later, WEEK, sunday);
    expect(paid.gold).toBe(200);
    // The next reset of the day keeps the receipt of the week.
    expect(claimQuest(paid.state, WEEK, sunday + 1000).gold).toBe(0);
  });
  it('is not paid for a week of the old two slots', () => {
    const state = finished();
    state.weekly.quests = state.weekly.quests.filter(q => LEGACY_WEEKLY_SLOTS.includes(q.slot));
    expect(parseQuestState(structuredClone(state))).not.toBeNull();
    expect(periodBonus(state.weekly)).toBeNull();
    expect(claimQuest(state, WEEK, T0)).toEqual({ state, gold: 0 });
  });
  it('keeps a week of an outdated event schedule whose bonus is claimed, so the redraw cannot pay it again', () => {
    const stale = finished(), w15 = stale.weekly.quests.find(q => q.slot === 'V')!;
    Object.assign(w15, { typeId: 'W15', target: 3, progress: 3, distinct: [], params: { eventWeek: '2026-11-09', eventId: 'retired' } });
    stale.weekly.catalogueVersion = 2;
    for (const q of stale.weekly.quests) delete q.receipt;
    expect(parseQuestState(structuredClone(stale))?.weekly.quests).toEqual([]);
    stale.weekly.bonus = `quest:${WEEK}`;
    const read = parseQuestState(structuredClone(stale))!;
    expect(read.weekly).toEqual(stale.weekly);
    const next = activateQuests(read, { profileId: 'p', now: T0, zone: 'UTC', inventory, intentional: false }).state;
    expect(claimQuest(next, WEEK, T0).gold).toBe(0);
  });
  it('out of reach after an ended event quest, it does not hold back the check on Goals', () => {
    const state = finished(), w15 = state.weekly.quests.find(q => q.slot === 'V')!;
    delete w15.receipt;
    Object.assign(w15, { typeId: 'W15', target: 3, progress: 1, distinct: [], params: { eventWeek: '2026-11-02', eventId: 'x' } });
    for (const q of state.daily.quests) finish(q);
    state.daily.bonus = `quest:${KINDS[0].BONUS}`;
    const at: GoalClaimPorts = { session: { stats: { p: newProfileStats() } }, query: { features: { quests: true, progression: false } as GoalClaimPorts['query']['features'] }, quests: { view: () => ({ state, status: 'saved', pendingReceiptIds: [] }) }, now: () => T0 };
    expect(goalsMark(at, profile)).toEqual({ kind: 'done' });
  });
});
