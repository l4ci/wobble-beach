/** Plausibility bounds for saved and uploaded stats. Honest play stays far below every number; they only stop edited saves. */

/** Upper bound for `xp`. */
export const SAVE_XP_MAX = 100_000_000;
/** Upper bound for `gold` and `goldEarned`; the relation between the two is checked on push, not here. */
export const SAVE_GOLD_MAX = 1_000_000_000;
/** Upper bound for every stats counter (games, points, seconds, ...). */
export const SAVE_COUNTER_MAX = 10_000_000;
/** Upper bound for `rewardStreak` and `rewardLevel`. */
export const SAVE_REWARD_STREAK_MAX = 100_000;
/** A push may raise gold and XP by at most this much per elapsed day of server time (at least one day counts). Gold may also rise only as far as `goldEarned` rose. */
export const SYNC_GOLD_PER_DAY_MAX = 50_000;
export const SYNC_XP_PER_DAY_MAX = 50_000;
/** Absolute ceilings for a stats document pushed when the server holds no version of it yet (no baseline to measure growth from). */
export const SYNC_FIRST_GOLD_MAX = 2_000_000;
export const SYNC_FIRST_XP_MAX = 2_000_000;
/** A pushed `updatedAt` further ahead of the server clock is clamped to now plus this. */
export const SYNC_FUTURE_SKEW_MS = 5 * 60_000;
