import { bool, int, isObj, lit, obj, opt, type Check } from './check';

/** Games an account plays before its rating counts as settled (decision D5 on #88): the Elo step is bigger until then. */
export const RATING_PROVISIONAL_GAMES = 10;

/** The ranked modes (#2926), each with its own rating, rank and board. A message without a mode means `classic`. */
export const RANKED_MODES = ['classic', 'turbo'] as const;
export type RankedMode = typeof RANKED_MODES[number];
export const isRankedMode: Check<RankedMode> = lit(...RANKED_MODES);

/** An account's rating in one mode; `{ rating: null }` before its first rated game there. */
export type RatingStanding = { rating: number; games: number; provisional: boolean } | { rating: null };

/**
 * Reply of `GET /account/rating` (#1331): the account's Elo rating from verified ranked results, the number of rated games and
 * whether the rating is still provisional (`games < RATING_PROVISIONAL_GAMES`). An account that never finished a rated game
 * reads `{ rating: null }`. The leaderboard (#1333) shows the same three values.
 * They are the Classic rating; `turbo` (#2926) is the other one, absent while the server has Ranked Turbo switched off.
 */
export type AccountRating = RatingStanding & { turbo?: RatingStanding };
const rated = obj<{ rating: number; games: number; provisional: boolean }>({ rating: int(), games: int(1), provisional: bool });
const isStanding: Check<RatingStanding> = (v): v is RatingStanding => isObj(v) && (v.rating === null || rated(v));
export const isAccountRating: Check<AccountRating> = (v): v is AccountRating => isStanding(v) && opt(isStanding)((v as AccountRating).turbo);
