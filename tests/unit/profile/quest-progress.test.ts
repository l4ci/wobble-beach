import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE, QUEST_MODIFIERS } from '../../../src/profile/quest-catalogue';
import { questIncrement } from '../../../src/profile/quest-progress';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';
const capture: QuestMatchCapture = {
  matchId: 'm', profileId: 'p', side: 1, sequence: 1, instanceIds: [], rules: {
    mode: 'bot', turbo: true, setsMode: 3, custom: { ...CUSTOM_DEFAULT }
  }, loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1
};
const result: QuestMatchResult = {
  endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [1, 35], smashes: [0, 6]
};
describe('per-row counting contract', () => {
  it.each(QUEST_CATALOGUE.filter(d => d.id !== 'W01'))('$id counts its own normal scored end only', def => {
    const q: QuestInstance = {
      id: 'q', typeId: def.id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: {
        color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1
      }
    };
    const m = { ...capture, rules: { ...capture.rules, custom: { ...CUSTOM_DEFAULT } } };
    if (def.family === 'custom') {
      const [rule, value] = QUEST_MODIFIERS[Number(def.id.slice(1)) - (def.id[0] === 'D' ? 13 : 9)]!;
      q.params.rule = rule;
      q.params.value = value;
      m.rules.custom.on = true;
      m.rules.custom[rule] = value;
    }
    expect(questIncrement(q, m, result)).not.toBe(0);
    for (const endKind of ['afk', 'forfeit', 'abandoned'] as const)
      expect(questIncrement(q, m, { ...result, endKind })).toBe(0);
    expect(questIncrement(q, m, { ...result, replay: true })).toBe(0);
    expect(questIncrement(q, { ...m, rules: { ...m.rules, mode: 'bots' } }, result)).toBe(0);
    if (def.restriction === 'guarded' || def.restriction === 'custom')
      for (const points of [5, 10])
        expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, points } } }, result)).toBe(0);
    if (def.restriction === 'guarded')
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true, points: 15 } } }, result)).not.toBe(0);
    if (def.family === 'custom') {
      const rule = q.params.rule!;
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, [rule]: 999 } } }, result)).toBe(0);
    }
    if (def.restriction === 'standard')
      expect(questIncrement(q, { ...m, rules: { ...m.rules, custom: { ...m.rules.custom, on: true } } }, result)).toBe(0);
  });
  it('counts all sets and the captured side', () => {
    const q: QuestInstance = {
      id: 'q', typeId: 'D02', slot: 'A', target: 50, gold: 5, progress: 0, distinct: [], params: {}
    };
    expect(questIncrement(q, capture, result)).toBe(42);
    expect(questIncrement({ ...q, typeId: 'D10' }, capture, result)).toBe(2);
  });
});
