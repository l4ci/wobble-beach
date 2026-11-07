import type { GameMode, RuleInputs } from '../config/rules';
import type { ProfileStats } from '../config/types';
import { matchRewardsAllowed, type Award } from './economy';

/** Highest multiplier step: a streak of 10 or more pays 2.0x. */
export const STREAK_CAP = 10;

/**
 * Only bot and online matches take part in the reward streak, and only while their rules still pay rewards.
 * `matchRewardsAllowed` alone is a reward gate: it lets 2p and tournament through.
 */
export function streakEligible(mode: GameMode, rules: Pick<RuleInputs, 'mode' | 'custom'>): boolean {
  return (mode === 'bot' || mode === 'online') && matchRewardsAllowed(rules);
}

/** Count after one eligible match: a win adds one (saturating at the safe integer bound), a loss resets. */
export function nextRewardStreak(count: number, won: boolean): number {
  return won ? Math.min(count + 1, Number.MAX_SAFE_INTEGER) : 0;
}

/** Multiplier of the match that ended on `count` wins, in tenths: 10 (1.0x) for win 1, 12 for win 2, 13 for win 3, ..., 20 from win 10. */
export function streakTenths(count: number): number { return 10 + (count < 2 ? 0 : Math.min(count, STREAK_CAP)); }

export interface StreakAward { award: Award; count: number; tenths: number; extraXp: number; extraGold: number }

/** Final award of a won eligible match: the base (difficulty, points and set/match extras already inside) plus the rounded streak extra. */
export function streakAward(base: Award, count: number): StreakAward {
  const tenths = streakTenths(count), bonus = tenths - 10;
  const extraXp = Math.round(base.xp * bonus / 10), extraGold = Math.round(base.gold * bonus / 10);
  return { award: { ...base, xp: base.xp + extraXp, gold: base.gold + extraGold }, count, tenths, extraXp, extraGold };
}

/** Writes the count; a reset of an absent count leaves the optional field absent. */
export function setRewardStreak(st: ProfileStats, count: number): void {
  if (count === 0 && st.rewardStreak === undefined) return;
  st.rewardStreak = count;
}
