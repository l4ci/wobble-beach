import { describe, expect, it } from 'vitest';
import { rankedRules } from '@wobble/shared/protocol';
import { departureBase } from '../../../src/profile/economy';
import { QUEST_CATALOGUE } from '../../../src/profile/quest-catalogue';
import { questIncrement } from '../../../src/profile/quest-progress';
import type { QuestInstance, QuestMatchCapture, QuestMatchResult } from '../../../src/config/quests';

// AC-7 of #2926: a ranked match pays by the rules of its ticket and by nothing else, so both modes count alike.

/** What a won ranked match of `mode` adds to a quest of each kind; 0 = it does not count. */
function questSteps(mode: 'classic' | 'turbo', points: number): Record<string, number | string> {
  const { mode: game, turbo, setsMode, custom } = rankedRules(mode);
  const match: QuestMatchCapture = {
    matchId: 'm', profileId: 'p', side: 0, sequence: 1, instanceIds: [], rules: { mode: game, turbo, setsMode, custom: { ...custom } },
    loadout: { color: 'Blau', items: ['bumps'], ball: 'ball:logo' }, botLevel: 1,
  };
  const result: QuestMatchResult = { endKind: 'normal', setScores: [[points, 4]], winner: 0, touches: [35, 1], smashes: [6, 0] };
  return Object.fromEntries(QUEST_CATALOGUE.map(def => {
    const q: QuestInstance = { id: 'q', typeId: def.id, slot: def.slot, target: 99, gold: def.gold, progress: 0, distinct: [], params: { color: 'Blau', item: 'bumps', ball: 'ball:logo', botLevel: 1 } };
    return [def.id, questIncrement(q, match, result)];
  }));
}

describe('2926 rewards of a ranked match', () => {
  it('every quest that counts a Classic match counts a Turbo match the same; the Turbo quest counts only Turbo', () => {
    const classic = questSteps('classic', 10), turbo = questSteps('turbo', 10);
    expect(Object.values(classic).filter(n => n !== 0).length).toBeGreaterThan(5);
    expect(classic.D08).toBe(0);
    expect(turbo).toEqual({ ...classic, D08: 1 });
  });

  it('a Turbo win to 10 is a whole match: the full bonus for the game and the win, and the pay per point up to 10', () => {
    const award = (mode: 'classic' | 'turbo', points: number) => departureBase({ sets: [1, 0], setScores: [[points, 4]], score: [points, 4], smashes: [2, 0] }, 0, 0, rankedRules(mode), [0, 0]);
    const classic = award('classic', 15), turbo = award('turbo', 10);
    expect(classic).toEqual({ gold: 30, xp: 114, goldPoints: 15, goldSets: 5, goldGame: 10 });
    expect(turbo).toEqual({ gold: 23, xp: 104, goldPoints: 10, goldSets: 3, goldGame: 10 });   // 5 points fewer: 2 XP each, 1 gold each and a smaller set extra
  });
});
