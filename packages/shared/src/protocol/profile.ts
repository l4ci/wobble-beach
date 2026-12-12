import { BOARD_NAME_MAX, isBoardCountry } from './board';
import { bool, int, nullable, obj, str, type Check } from './check';

/**
 * The public id of an account's profile (#2325): 16 random bytes in base64url, 22 characters. It names the profile in its public
 * address `#/p/<publicId>` and on leaderboard rows; it is random, never derived from the account or profile id, and goes with the
 * account. Anything else is never looked up.
 */
export const PUBLIC_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const isPublicId: Check<string> = (v): v is string => typeof v === 'string' && PUBLIC_ID_PATTERN.test(v);

/**
 * `GET /profiles/:publicId` (#2325 T1): the public profile of a listed or unlisted account, without signing in. Only what the
 * server holds itself: the board entry's name and flag, the level of the entry's profile from the ledger's XP, the rating and the
 * rank on the global board (null while the account is not ranked there). No e-mail, account id, profile id or device data.
 * A hidden entry and an unknown id both answer 404 `{ error: 'not-found' }`.
 */
export interface PublicProfile {
  name: string;
  /** A board country (`XX` = no flag). */
  country: string;
  level: number;
  /** Integer Elo; null without a rated or held ranked duel. */
  rating: number | null;
  /** The rating is provisional (`RATING_PROVISIONAL_GAMES`); false without a rating. */
  provisional: boolean;
  /** Competition rank on the global board; null when the account is not listed there (inactive, unrated). */
  rank: number | null;
}

// The client puts these numbers into markup on the strength of this guard, as with the leaderboard (#1334).
export const isPublicProfile: Check<PublicProfile> = obj<PublicProfile>({
  name: str(1, BOARD_NAME_MAX), country: isBoardCountry, level: int(1), rating: nullable(int()), provisional: bool, rank: nullable(int(1)),
});
