import { describe, expect, it } from 'vitest';
import type { QuestInstance, QuestState } from '../../../src/config/quests';
import { questOpenCount } from '../../../src/ui/components/quests';

function board(daily: number[], weekly: number[]): QuestState {
  const quests = (progress: number[]): QuestInstance[] => progress.map((value, i) => ({
    id: `quest-${i}`, typeId: 'D02', slot: 'A', target: 10, gold: 5,
    progress: value, distinct: [], params: {},
  }));
  return {
    schemaVersion: 1, settlementSequence: 0, zone: 'Europe/Berlin', archived: [],
    daily: { key: '2026-11-14', kind: 'daily', catalogueVersion: 1, quests: quests(daily) },
    weekly: { key: '2026-11-09', kind: 'weekly', catalogueVersion: 1, quests: quests(weekly) },
  };
}

describe('questOpenCount', () => {
  it('returns null when no board is available', () => {
    expect(questOpenCount(null)).toBeNull();
  });
  it('counts every daily and weekly goal when all are open', () => {
    expect(questOpenCount(board([0, 0, 0], [0, 0]))).toBe(5);
  });
  it('counts unfinished goals and excludes completed goals awaiting credit', () => {
    const state = board([0, 4, 10], [10, 7]);
    state.daily.quests[2]!.receipt = 'quest:credited';
    expect(questOpenCount(state)).toBe(3);
  });
  it('returns zero when every goal is complete, including before credit is saved', () => {
    expect(questOpenCount(board([10, 10, 10], [10, 10]))).toBe(0);
  });
});
