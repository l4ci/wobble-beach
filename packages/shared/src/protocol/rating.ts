import { bool, int, isObj, obj, type Check } from './check';

/** Games an account plays before its rating counts as settled (decision D5 on #88): the Elo step is bigger until then. */
export const RATING_PROVISIONAL_GAMES = 10;

/**
 * Reply of `GET /account/rating` (#1331): the account's Elo rating from verified ranked results, the number of rated games and
 * whether the rating is still provisional (`games < RATING_PROVISIONAL_GAMES`). An account that never finished a rated game
 * reads `{ rating: null }`. The leaderboard (#1333) shows the same three values.
 */
export type AccountRating = { rating: number; games: number; provisional: boolean } | { rating: null };
const rated = obj<{ rating: number; games: number; provisional: boolean }>({ rating: int(), games: int(1), provisional: bool });
export const isAccountRating: Check<AccountRating> = (v): v is AccountRating => isObj(v) && (v.rating === null || rated(v));
