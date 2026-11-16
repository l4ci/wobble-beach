import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE, QUEST_MODIFIERS } from '../../../src/profile/quest-catalogue';
import { questIncrement } from '../../../src/profile/quest-progress';
import { QUEST_MODES, questModeRules } from '../../../src/profile/quest-modes';
import { CUSTOM_DEFAULT, type GameMode } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';

const result: QuestMatchResult = { endKind: 'normal', setScores: [[15, 12], [10, 15], [13, 15]], winner: 1, touches: [1, 35], smashes: [0, 6] };

function instance(id: QuestInstance['typeId']): QuestInstance {
  const def = QUEST_CATALOGUE.find(d => d.id === id)!;
  const q: QuestInstance = { id: 'q', typeId: id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1 } };
  if (def.family === 'custom') {
    const [rule, value] = QUEST_MODIFIERS[Number(id.slice(1)) - (id[0] === 'D' ? 13 : 9)]!;
    q.params.rule = rule;
    q.params.value = value;
  }
  return q;
}

/** A finished match through the real progress rules; Custom rules are set the way a player would set them. */
function counts(q: QuestInstance, mode: GameMode, custom: 'off' | 'low' | 'ok'): boolean {
  const rules = { ...CUSTOM_DEFAULT, on: custom !== 'off', points: custom === 'low' ? 10 : 15 };
  if (q.params.rule) rules[q.params.rule] = q.params.value!;
  const match: QuestMatchCapture = {
    matchId: 'm', profileId: 'p', side: 1, sequence: 1, instanceIds: [],
    rules: { mode, turbo: true, setsMode: 3, custom: rules },
    loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1,
  };
  return questIncrement(q, match, result) !== 0;
}

describe('quest help rules follow the progress rules', () => {
  it.each(QUEST_CATALOGUE.filter(d => d.id !== 'W01'))('$id crosses exactly the modes where no match counts', def => {
    const q = instance(def.id);
    const crossed = QUEST_MODES.filter(mode => !(['off', 'low', 'ok'] as const).some(custom => counts(q, mode, custom)));
    expect(questModeRules(q).crossed).toEqual(crossed);
  });

  it.each(QUEST_CATALOGUE.filter(d => d.id !== 'W01'))('$id describes its Custom rules behaviour as the progress rules apply it', def => {
    const q = instance(def.id);
    const any = (custom: 'off' | 'low' | 'ok') => (['bot', '2p', 'online'] as const).some(mode => counts(q, mode, custom));
    const off = any('off'), low = any('low'), ok = any('ok');
    const expected = off && !ok ? 'crossed' : off && ok && !low ? 'min-points' : !off && ok ? 'required' : 'none';
    expect(questModeRules(q).custom).toBe(expected);
  });

  it('W01 counts in no game and lists nothing', () => {
    const q = instance('W01');
    expect(QUEST_MODES.some(mode => (['off', 'low', 'ok'] as const).some(custom => counts(q, mode, custom)))).toBe(false);
    expect(questModeRules(q)).toEqual({ crossed: [], custom: 'none' });
  });

  it('pins the known rule differences', () => {
    expect(questModeRules(instance('D09'))).toEqual({ crossed: ['bots'], custom: 'crossed' });
    expect(questModeRules(instance('D05'))).toEqual({ crossed: ['bots'], custom: 'min-points' });
    expect(questModeRules(instance('D04'))).toEqual({ crossed: ['2p', 'tournament', 'online', 'bots'], custom: 'min-points' });
    expect(questModeRules(instance('D13')).custom).toBe('required');
  });
});
