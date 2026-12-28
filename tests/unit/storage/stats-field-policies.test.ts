import { describe, expect, it } from 'vitest';
import type { ProfileStats } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { mergeStats } from '../../../src/storage/sync-core';

// Independent fixture: every ordinary field differs, and a real join forces a merge.
const winner: ProfileStats = {
  ...newProfileStats(), games: 100, wins: 80, losses: 20, points: 200, pointsAgainst: 150,
  touches: 300, smashes: 40, faults: 5, longestRally: 30, botWins: [1, 2, 3],
  tournaments: 4, tournamentWins: 2, seconds: 3600, bestStreak: 8, streak: 3,
  botWatchSeconds: 500, shutouts: 2, comebacks: 3, turboWins: 6, bo3Wins: 4,
  cleanWins: 5, maxSmashGame: 7, secret: { sun: 1 }, gold: 3, xp: 500,
  inviteToken: 'mine', rewardStreak: 2, afkReceipts: ['mine'], onlineWins: 9,
  goldEarned: 100, rewardLevel: 3, quests: { future: ['opaque'] },
};
const loser: ProfileStats = {
  ...newProfileStats(), inviteToken: 'theirs', rewardStreak: 5, afkReceipts: ['theirs'],
  onlineWins: 1, goldEarned: 400, rewardLevel: 7, quests: { other: true }, linkJoins: ['new'],
};

describe('stats field policies', () => {
  for (const key of Object.keys(winner) as (keyof ProfileStats)[]) {
    it(`${key} retains the winning document's value`, () => {
      expect(mergeStats(winner, loser)?.[key]).toEqual(winner[key]);
    });
  }
  it('2976 keeps the higher runBest of two devices, whichever document wins', () => {
    const best = (a?: number, b?: number) => mergeStats({ ...winner, ...(a && { runBest: a }) }, { ...loser, ...(b && { runBest: b }) });
    expect([best(3, 8)?.runBest, best(8, 3)?.runBest, best(undefined, 5)?.runBest, best(5)?.runBest]).toEqual([8, 8, 5, 5]);
    expect(best()).not.toHaveProperty('runBest');
  });
  it('keeps absent optional fields absent and opaque winner fields intact', () => {
    const futureWinner = { ...newProfileStats(), future: { version: 8 } };
    const result = mergeStats(futureWinner, loser);
    expect(result).toMatchObject({ future: { version: 8 }, linkJoins: ['new'] });
    for (const key of ['inviteToken', 'rewardStreak', 'afkReceipts', 'onlineWins', 'goldEarned', 'rewardLevel', 'quests', 'achClaims']) {
      expect(result).not.toHaveProperty(key);
    }
  });
});
