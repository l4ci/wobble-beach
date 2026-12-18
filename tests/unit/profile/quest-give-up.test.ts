import { describe, expect, it } from 'vitest';
import { QUEST_CATALOGUE } from '../../../src/profile/quest-catalogue';
import { questIncrement } from '../../../src/profile/quest-progress';
import { settleQuestMatch } from '../../../src/profile/quest-model';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';

const capture = (side: 0 | 1): QuestMatchCapture => ({
  matchId: 'm', profileId: 'p', side, sequence: 1, instanceIds: [], rules: { mode: 'bot', turbo: false, setsMode: 3, custom: { ...CUSTOM_DEFAULT } },
  loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1,
});
/** Set 1 finished 15:11, set 2 open at 6:9; touches 20:15, smashes 4:2. */
const result: QuestMatchResult = { endKind: 'giveup', setScores: [[15, 11]], open: [6, 9], winner: 1, touches: [20, 15], smashes: [4, 2] };
const instance = (id: string, def: (typeof QUEST_CATALOGUE)[number]): QuestInstance => ({ id, typeId: def.id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1 } });
const byMetric = (metric: string) => QUEST_CATALOGUE.find(d => d.metric === metric && d.family !== 'custom' && !['visit', 'event'].includes(d.restriction as string))!;

describe('quest increments of a give-up (#2410)', () => {
  it('counts the points including the open set, the finished sets won, the touches and the smashes', () => {
    expect(questIncrement(instance('a', byMetric('points')), capture(0), result)).toBe(21);
    expect(questIncrement(instance('a', byMetric('points')), capture(1), result)).toBe(20);
    expect(questIncrement(instance('a', byMetric('sets')), capture(0), result)).toBe(1);
    expect(questIncrement(instance('a', byMetric('sets')), capture(1), result)).toBe(0);   // the open set never counts as won
    expect(questIncrement(instance('a', byMetric('touches')), capture(0), result)).toBe(20);
    expect(questIncrement(instance('a', byMetric('smashes')), capture(1), result)).toBe(2);
  });
  it('keeps the anyCustom class (#2587): a Custom match with odd values still counts its points', () => {
    const def = QUEST_CATALOGUE.find(d => d.restriction === 'anyCustom' && d.metric === 'points')!;
    const cap = capture(0); cap.rules = { ...cap.rules, custom: { ...CUSTOM_DEFAULT, on: true, points: 21, gravity: .7 } };
    expect(questIncrement(instance('a', def), cap, result)).toBe(21);
  });
  it('counts nothing for a goal to play or win a match, a colour or a bot level, for either seat', () => {
    for (const def of QUEST_CATALOGUE.filter(d => !['points', 'sets', 'touches', 'smashes'].includes(d.metric as string) && d.id !== 'W15'))
      for (const side of [0, 1] as const) expect(questIncrement(instance('a', def), capture(side), result), `${def.id} seat ${side}`).toBe(0);
  });
  it('settles through settleQuestMatch and advances the sequence once', () => {
    const q = instance('q1', byMetric('points'));
    const state = { settlementSequence: 0, daily: { quests: [q] }, weekly: { quests: [] }, archived: [] } as never;
    const cap = { ...capture(0), instanceIds: ['q1'] };
    const { state: next } = settleQuestMatch(state, cap, result);
    expect((next as { daily: { quests: QuestInstance[] } }).daily.quests[0]!.progress).toBe(21);
    const again = settleQuestMatch(next, cap, result);
    expect(again.state).toBe(next);
  });
});
