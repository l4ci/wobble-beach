import { BOARD_NAME_MAX, isBoardCountry, isProfileLook, type ProfileLook } from './board';
import { bool, exact, int, lit, nullable, obj, opt, str, type Check } from './check';

/**
 * The public id of an account's profile (#2325): 16 random bytes in base64url, 22 characters. It names the profile in its public
 * address `#/p/<publicId>` and on leaderboard rows; it is random, never derived from the account or profile id, and goes with the
 * account. Anything else is never looked up.
 */
export const PUBLIC_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const isPublicId: Check<string> = (v): v is string => typeof v === 'string' && PUBLIC_ID_PATTERN.test(v);

/**
 * A seat of an online match ticket asks whether `publicId`, the id the other seat sent in its hello, is the public id of the
 * account that holds the other seat (#2370). The answer names no id, so a seat learns nothing the other seat did not send.
 */
export interface MatchPublicIdCheck { publicId: string }
export interface MatchPublicIdVerdict { confirmed: boolean }
export const isMatchPublicIdCheck: Check<MatchPublicIdCheck> = exact<MatchPublicIdCheck>({ publicId: isPublicId });
export const isMatchPublicIdVerdict: Check<MatchPublicIdVerdict> = obj<MatchPublicIdVerdict>({ confirmed: bool });

/**
 * How the signed-in viewer stands to a profile it reads (`GET /profiles/:publicId` with a session, #2326): `self`, `friend`, `outgoing`
 * (the viewer asked), `incoming` (the profile asked the viewer), or `none`. Absent without a session.
 */
export const FRIEND_RELATIONS = ['self', 'friend', 'outgoing', 'incoming', 'none'] as const;
export type FriendRelation = typeof FRIEND_RELATIONS[number];
export const isFriendRelation: Check<FriendRelation> = lit(...FRIEND_RELATIONS);

/**
 * The score of two friends (#2329) from the reader's side: the verified, settled online matches between the two accounts (ranked,
 * quick, room and challenge, also from before the friendship) that the reader won and lost. A match always has a winner, so the
 * matches played are `won + lost`; the friend reads the same numbers swapped.
 */
export interface HeadToHead { won: number; lost: number }
export const isHeadToHead: Check<HeadToHead> = obj<HeadToHead>({ won: int(0), lost: int(0) });

/**
 * The statistics of a public profile (#2325 T2): the server's own counts for the board profile, the frozen cutover baseline plus
 * the verified tickets settled since (#1481). Totals add; `bestStreak` is the longer of the two; `wins` never exceeds `matches`.
 * `seconds`: play time.
 */
export interface PublicProfileStats { matches: number; wins: number; bestStreak: number; onlineWins: number; smashes: number; seconds: number }
const isPublicProfileStats: Check<PublicProfileStats> = obj<PublicProfileStats>({
  matches: int(0), wins: int(0), bestStreak: int(0), onlineWins: int(0), smashes: int(0), seconds: int(0),
});

/** The Turbo rating of a public profile (#2926), with the meaning of the same three fields of `PublicProfile`. */
export interface PublicProfileTurbo { rating: number | null; provisional: boolean; rank: number | null }
const isPublicProfileTurbo: Check<PublicProfileTurbo> = obj<PublicProfileTurbo>({ rating: nullable(int()), provisional: bool, rank: nullable(int(1)) });

/**
 * `GET /profiles/:publicId` (#2325): the public profile of a listed or unlisted account, without signing in. Only what the
 * server holds itself: the board entry's name and flag, the level of the entry's profile from the ledger's XP, the rating and the
 * rank on the global board (null while the account is not ranked there), the statistics the server counts (T2) and the look the
 * client published, without the items the profile does not own (null when none was published). No e-mail, account id,
 * profile id or device data. A hidden entry and an unknown id both answer 404 `{ error: 'not-found' }`.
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
  /** The same for Ranked Turbo (#2926); the three fields above are Classic. Absent while the server has it switched off. */
  turbo?: PublicProfileTurbo;
  stats: PublicProfileStats;
  look: ProfileLook | null;
  /** Only with a session (#2326): how the reader stands to this profile, and whether it can send a friend request now. */
  relation?: FriendRelation;
  canRequest?: boolean;
  /** Only for a friend (#2329): the score of the reader against this profile. */
  score?: HeadToHead;
}

// The client puts these numbers into markup on the strength of this guard, as with the leaderboard (#1334).
export const isPublicProfile: Check<PublicProfile> = obj<PublicProfile>({
  name: str(1, BOARD_NAME_MAX), country: isBoardCountry, level: int(1), rating: nullable(int()), provisional: bool, rank: nullable(int(1)), turbo: opt(isPublicProfileTurbo),
  stats: isPublicProfileStats, look: nullable(isProfileLook), relation: opt(isFriendRelation), canRequest: opt(bool), score: opt(isHeadToHead),
});
