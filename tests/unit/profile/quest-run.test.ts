import { describe, expect, it } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult, QuestTypeId } from '../../../src/config/quests';
import { questDefinition } from '../../../src/profile/quest-catalogue';
import { questModeRules } from '../../../src/profile/quest-modes';
import { questIncrement } from '../../../src/profile/quest-progress';

// What a match of a Bonus Run counts for each quest (#3099): a run is one match and, from its third win on, one win.
const params = { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 0 };
const quest = (typeId: QuestTypeId, over: Partial<QuestInstance['params']> = {}): QuestInstance => {
  const { slot, gold } = questDefinition(typeId)!;
  return { id: 'q', typeId, slot, target: 99, gold, progress: 0, distinct: [], params: { ...params, ...over } };
};
const match = (step: number, picks: string[] = [], botLevel = 0): QuestMatchCapture => ({
  matchId: 'm', profileId: 'p', side: 0, sequence: 1, instanceIds: [], botLevel,
  rules: { mode: 'bot', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT }, run: { v: 1, step, picks } },
  loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' },
});
const won: QuestMatchResult = { endKind: 'normal', setScores: [[5, 2]], winner: 0, touches: [20, 9], smashes: [4, 0] };
const lost: QuestMatchResult = { ...won, setScores: [[2, 5]], winner: 1 };
const steps = (id: QuestTypeId, result: QuestMatchResult): (number | string)[] => [1, 2, 3, 4].map(step => questIncrement(quest(id), match(step), result));

describe('quests in a Bonus Run (#3099)', () => {
  it.each(['D01', 'W04', 'W05'] as const)('%s counts the run once, when its first match ends', id => {
    expect(steps(id, won)).toEqual([1, 0, 0, 0]);
    expect(steps(id, lost)).toEqual([1, 0, 0, 0]);
  });
  it.each(['D09', 'W06', 'D10', 'W08'] as const)('%s counts one win, with the third won match', id => {
    expect(steps(id, won)).toEqual([0, 0, 1, 0]);
    expect(steps(id, lost)).toEqual([0, 0, 0, 0]);
  });
  it.each([['D02', 5], ['W07', 5], ['D03', 20], ['D11', 4], ['D05', 1], ['D06', 1], ['D07', 1], ['D04', 1], ['W02', 'Blau'], ['W03', '0']] as const)('%s counts in every match', (id, n) => {
    expect(steps(id, won)).toEqual([n, n, n, n]);
  });
  it('D04 counts only against the level it names', () => {
    expect(questIncrement(quest('D04'), match(5, [], 1), won)).toBe(0);
    expect(questIncrement(quest('D04', { botLevel: 1 }), match(5, [], 1), won)).toBe(1);
  });
  it('points leave out the ones of Head Start, also in a match given up', () => {
    expect(questIncrement(quest('D02'), match(3, ['start', 'start']), won)).toBe(3);
    const gaveUp: QuestMatchResult = { ...won, endKind: 'giveup', setScores: [], winner: 1 };
    expect(questIncrement(quest('D02'), match(3, ['start', 'start']), { ...gaveUp, open: [3, 4] })).toBe(1);
    expect(questIncrement(quest('D01'), match(1), { ...gaveUp, open: [3, 4] })).toBe(0);
  });
  it('names the Bonus Run where a quest never counts in it, and only there', () => {
    const out = (id: QuestTypeId, over = {}) => questModeRules(quest(id, over)).run;
    for (const id of ['D01', 'D02', 'D04', 'D05', 'D09', 'D10', 'D11', 'W03', 'W06', 'W08'] as const) expect(out(id), id).not.toBe('crossed');
    for (const id of ['D08', 'D12'] as const) expect(out(id), id).toBe('crossed');
    const event = weeklyEventAt(Date.parse('2026-12-29T12:00:00Z'))!;
    const w15 = quest('W15', { eventWeek: event.weekId, eventId: event.eventId });
    expect(questIncrement(w15, match(1), won)).toBe(0); expect(questModeRules(w15).run).toBe('none');   // its help names its own modes
    expect(out('D13', { rule: 'gravity', value: 1.4 })).toBe('crossed');
    expect(out('W01')).toBe('none');
    expect([out('D01'), out('W05'), out('D09'), out('W08'), out('D02')]).toEqual(['one-match', 'one-match', 'one-win', 'one-win', 'any']);
  });
});
