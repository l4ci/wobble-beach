/** Plausibility bounds for saved and uploaded stats. Honest play stays far below every number; they only stop edited saves. */

/** Upper bound for `xp`. */
export const SAVE_XP_MAX = 100_000_000;
/** Upper bound for every stats counter (games, points, seconds, ...). */
export const SAVE_COUNTER_MAX = 10_000_000;
/** Upper bound for `rewardStreak` and `rewardLevel`. */
export const SAVE_REWARD_STREAK_MAX = 100_000;
/** Gold that may exceed `goldEarned`: gold from before the lifetime counter existed (2026-11-12) was never added to it. Skipped while `goldEarned` is absent. */
export const SAVE_LEGACY_GOLD_ALLOWANCE = 100_000;

/** A push may raise gold and XP by at most this much per elapsed day (at least one day counts). */
export const SYNC_GOLD_PER_DAY_MAX = 50_000;
export const SYNC_XP_PER_DAY_MAX = 50_000;
/** A pushed `updatedAt` may lie this far ahead of the server clock. */
export const SYNC_FUTURE_SKEW_MS = 5 * 60_000;
