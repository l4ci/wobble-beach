import { describe, expect, it } from 'vitest';
import { awardFor } from '../../../src/profile/economy';
import { nextRewardStreak, setRewardStreak, streakAward, streakEligible, streakTenths } from '../../../src/profile/reward-streak';
import { newProfileStats } from '../../../src/profile/model';


describe('reward streak (#297)', () => {
  it('multiplier steps: 1.0, 1.2, 1.3 ... 2.0, then capped', () => {
    expect([1, 2, 3, 4, 9, 10, 11, 500].map(streakTenths)).toEqual([10, 12, 13, 14, 19, 20, 20, 20]);
  });
  it('a win adds one and saturates, a loss resets', () => {
    expect(nextRewardStreak(0, true)).toBe(1); expect(nextRewardStreak(7, false)).toBe(0);
    expect(nextRewardStreak(Number.MAX_SAFE_INTEGER, true)).toBe(Number.MAX_SAFE_INTEGER);
  });
  it('extras are rounded from the final base and add to it once', () => {
    expect(streakAward({ xp: 110, gold: 20 }, 1)).toMatchObject({ award: { xp: 110, gold: 20 }, extraXp: 0, extraGold: 0, tenths: 10 });
    expect(streakAward({ xp: 55, gold: 25, goldPoints: 10, goldSets: 5, goldGame: 10 }, 2)).toMatchObject({ award: { xp: 66, gold: 30, goldPoints: 10, goldSets: 5, goldGame: 10 }, extraXp: 11, extraGold: 5 });
    expect(streakAward({ xp: 33, gold: 7 }, 10)).toMatchObject({ award: { xp: 66, gold: 14 } });
  });
  it('Bo5 stays above Bo3 under equal streaks', () => {
    for (const n of [1, 2, 5, 10]) expect(streakAward({ xp: 100, gold: 70 }, n).award.gold).toBeGreaterThan(streakAward({ xp: 100, gold: 50 }, n).award.gold);
  });
  it('only bot and online matches are eligible, Custom included', () => {
    for (const m of ['bot', 'online'] as const) expect(streakEligible(m, true)).toBe(true);
    for (const m of ['2p', 'tournament', 'bots'] as const) expect(streakEligible(m, true)).toBe(false);
  });
  it('a reset of an absent count keeps the field absent', () => {
    const st = newProfileStats(); setRewardStreak(st, 0); expect('rewardStreak' in st).toBe(false);
    setRewardStreak(st, 2); setRewardStreak(st, 0); expect(st.rewardStreak).toBe(0);
  });
});

it('streak 2 multiplies the full points award after the bot factor', () => {
  const result = { winner: 0 as const, side: 0 as const, sets: [1, 0] as [number, number], setScores: [[15, 10]] as [number, number][], smashes: [0, 0] as [number, number], target: 15, pointsToWin: 15, mode: 'bot' as const, botLevel: 1 };
  expect(streakAward(awardFor(result), 2)).toMatchObject({ award: { gold: 36 }, extraGold: 6 });
  expect(streakAward(awardFor({ ...result, botLevel: 2 }), 2)).toMatchObject({ award: { gold: 54 }, extraGold: 9 });
});

describe('streak on short matches (#1048)', () => {
  it('streakEligible needs a full match', () => {
    expect(streakEligible('bot', true)).toBe(true);
    expect(streakEligible('bot', false)).toBe(false);
    expect(streakEligible('online', false)).toBe(false);
    expect(streakEligible('bot', true)).toBe(true);
  });
});
