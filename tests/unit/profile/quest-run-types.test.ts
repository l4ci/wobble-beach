import { describe, expect, it } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult, QuestPeriod, QuestState, QuestTypeId } from '../../../src/config/quests';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { activateQuests } from '../../../src/profile/quest-model';
import { questModeRules } from '../../../src/profile/quest-modes';
import { questIncrement } from '../../../src/profile/quest-progress';
import { parseQuestState } from '../../../src/storage/quest-codec';

// The quests about the Bonus Run (#3100): D19 and W16 count a run played, D20 its second win, W17 its third.
const RUN_TYPES: readonly QuestTypeId[] = ['D19', 'D20', 'W16', 'W17'];
const MONDAY = Date.parse('2026-12-28T12:00:00Z'), DAY = 86_400_000;
const inventory = { colors: ['Blau', 'Rot'], items: ['bumps'], balls: ['ball:logo'] };
const draw = (n: number, now = MONDAY, previous?: QuestState, event = true): QuestState =>
  activateQuests(previous, { profileId: `p${n}`, now, zone: 'UTC', inventory, intentional: false, event: event ? weeklyEventAt(now) : null }).state;
const boards = Array.from({ length: 600 }, (_, n) => draw(n));
const runs = (p: QuestPeriod): QuestInstance[] => p.quests.filter(q => RUN_TYPES.includes(q.typeId));

const quest = (typeId: QuestTypeId): QuestInstance => {
  const { slot, gold } = questDefinition(typeId)!;
  return { id: 'q', typeId, slot, target: 9, gold, progress: 0, distinct: [], params: {} };
};
const match = (step: number | null, mode: 'bot' | 'online' = 'bot'): QuestMatchCapture => ({
  matchId: 'm', profileId: 'p', side: 0, sequence: 1, instanceIds: [], botLevel: 0,
  rules: { mode, turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, ...(step === null ? {} : { run: { v: 1, step, picks: [] } }) },
  loadout: { color: 'Blau', items: [], ball: '' },
});
const won: QuestMatchResult = { endKind: 'normal', setScores: [[5, 2]], winner: 0, touches: [20, 9], smashes: [4, 0] };
const lost: QuestMatchResult = { ...won, setScores: [[2, 5]], winner: 1 };
const gaveUp: QuestMatchResult = { ...lost, endKind: 'giveup', setScores: [], open: [3, 4] };
const steps = (id: QuestTypeId, result: QuestMatchResult): (number | string)[] => [1, 2, 3, 4].map(step => questIncrement(quest(id), match(step), result));

describe('what a run counts for its quests', () => {
  it.each([
    ['D19', [1, 0, 0, 0], [1, 0, 0, 0]], ['W16', [1, 0, 0, 0], [1, 0, 0, 0]],
    ['D20', [0, 1, 0, 0], [0, 0, 0, 0]], ['W17', [0, 0, 1, 0], [0, 0, 0, 0]],
  ] as const)('%s counts once per run', (id, win, loss) => {
    expect(steps(id, won)).toEqual(win);
    expect(steps(id, lost)).toEqual(loss);
    expect(steps(id, gaveUp)).toEqual([0, 0, 0, 0]);
  });
  it.each(RUN_TYPES)('%s counts in no other game, and its help names no mode', id => {
    expect(questIncrement(quest(id), match(null), won)).toBe(0);
    expect(questIncrement(quest(id), match(null, 'online'), won)).toBe(0);
    expect(questModeRules(quest(id))).toEqual({ crossed: [], custom: 'none', run: 'none' });
  });
});

describe('the draw', () => {
  it('has goals and gold as approved', () => {
    expect(RUN_TYPES.map(id => { const d = questDefinition(id)!; return [id, d.slot, d.targets, d.gold]; })).toEqual([
      ['D19', 'A', [1], 5], ['D20', 'C', [1], 15], ['W16', 'R', [4, 5], 100], ['W17', 'V', [2], 150],
    ]);
  });
  it('gives each type to some boards and never two of them to one list', () => {
    const drawn = new Set(boards.flatMap(s => [...runs(s.daily), ...runs(s.weekly)].map(q => q.typeId)));
    expect([...drawn].sort()).toEqual([...RUN_TYPES].sort());
    expect(Math.max(...boards.flatMap(s => [runs(s.daily).length, runs(s.weekly).length]))).toBe(1);
  });
  it('marks a list with version 3 only when it holds one, so an older tab reads the others', () => {
    for (const s of boards) {
      expect(s.daily.catalogueVersion).toBe(runs(s.daily).length ? 3 : 1);
      expect(s.weekly.catalogueVersion).toBe(runs(s.weekly).length ? 3 : 2);
    }
    expect(new Set(Array.from({ length: 60 }, (_, n) => draw(n, MONDAY, undefined, false).weekly.catalogueVersion))).toEqual(new Set([1, 3]));
  });
  it('leaves a stored list alone until its period ends', () => {
    const old = boards.find(s => !runs(s.daily).length && !runs(s.weekly).length)!, id = Number(old.daily.quests[0]!.id.split(':')[0]!.slice(1));
    expect(draw(id, MONDAY + 3600_000, old)).toEqual(old);
    const next = draw(id, MONDAY + DAY, old);
    expect(next.weekly).toEqual(old.weekly);
    expect(next.daily.key).toBe('2026-12-29');
  });
});

describe('the stored list', () => {
  const held = (kind: 'daily' | 'weekly'): QuestState => structuredClone(boards.find(s => runs(s[kind]).length && !runs(s[kind === 'daily' ? 'weekly' : 'daily']).length)!);
  it('reads back every drawn state', () => {
    for (const s of boards) expect(parseQuestState(structuredClone(s))).toEqual(s);
  });
  it.each(['daily', 'weekly'] as const)('refuses a %s list whose version does not fit its quests', kind => {
    const low = held(kind); low[kind].catalogueVersion = kind === 'daily' ? 1 : 2;
    expect(parseQuestState(low)).toBeNull();
    const high = held(kind), other = kind === 'daily' ? 'weekly' : 'daily'; high[other].catalogueVersion = 3;
    expect(parseQuestState(high)).toBeNull();
  });
  it('refuses two run quests in one list', () => {
    const s = structuredClone(boards.find(b => b.daily.quests.some(q => q.typeId === 'D19'))!), c = s.daily.quests.find(q => q.slot === 'C')!;
    Object.assign(c, { typeId: 'D20', target: 1, progress: 0, params: {} });
    expect(parseQuestState(s)).toBeNull();
  });
});
