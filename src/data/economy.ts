// Economy table (numbers signed off on #16). All amounts before the factor.
// XP weights (#107): the game and win bonus carry most of it, points and smashes only a little. So a high
// Easy win (30 points, 15 smashes: 85 XP) stays below the weakest Medium win (turbo, 10 points: 100 XP), and the
// first match of a fresh profile lands on level 1 at Easy, on 2 at Medium and on at most 3 at Hard.
export const XP_PER_POINT = 2;
export const XP_PER_SMASH = 2;
/** A match of a Bonus Run (#2976) pays only for own points (gold as `GOLD_PER_POINT`) and smashes. */
export const RUN_XP_PER_POINT = 3;
export const RUN_XP_PER_SMASH = 1;
/** What one gold or XP card of a run pays with the next match (#3093), outside the bot factor. */
export const RUN_CARD_PAY = { gold: { gold: 5, xp: 0 }, xp: { gold: 0, xp: 25 } } as const;
export const XP_PER_GAME = 40;
export const XP_WIN_BONUS = 40;
export const GOLD_PER_POINT = 1;
/** Points per set of a full match (#1048): a shorter custom target pays the flat match XP pro rata and does not advance the reward streak. */
export const FULL_MATCH_POINTS = 15;
/** Extra per set actually won, for both sides, by effective points target. */
export const SET_EXTRA_BY_TARGET: Readonly<Record<number, number>> = { 5: 1, 10: 3, 15: 5, 21: 8, 25: 10 };
/** Set extra for a points target outside the table. */
export const SET_EXTRA = 5;
/** Extra for the match winner only. */
export const GAME_EXTRA = 10;
/** Once per profile, for its first completed human bot or online win; outside every multiplier. */
export const FIRST_WIN_GOLD = 100;
/** Least gold for the declared winner of an AFK end, even before any set was finished (#282). */
export const AFK_WINNER_MIN_GOLD = 20;
/** Gold for first place in a tournament. */
export const GOLD_TOURNAMENT_WIN = 60;
/** Gold of an achievement tier by its position (tier 1 to 4); a later tier pays the last value (#1406). */
export const ACH_TIER_GOLD: readonly number[] = [20, 50, 100, 200];
/** Gold per step of the sets achievement (`SETS_STEPS`: 1, 5, 20, 50 sets; #3166). A claim is stored as the step number, so step 2 keeps the 50 it paid at 2 sets. */
export const ACH_SETS_TIER_GOLD: readonly number[] = [20, 50, 100, 200];
/** Gold of the one tier of a hidden achievement. */
export const ACH_HIDDEN_GOLD = 50;
/** Gold of every tier of an achievement only the game can report (`AchievementTiers.reported`, #2937), whatever its position. */
export const ACH_REPORTED_TIER_GOLD = 10;
/** Gold of the one tier of a reported hidden achievement. */
export const ACH_REPORTED_HIDDEN_GOLD = 25;
/** The most gold one account can get from the reported achievements: the sum of all their tiers. The server enforces it. */
export const ACH_REPORTED_MAX = 505;
/** Factor on gold and XP per bot level (index in DIFF: Easy, Medium, Hard). */
export const BOT_FACTOR: readonly number[] = [0.5, 1, 1.5];
/** Level L starts at LEVEL_STEP · (L−1)² XP. */
export const LEVEL_STEP = 100;
