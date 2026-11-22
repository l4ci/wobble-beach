import { bool, int, isBoardCountry, list, lit, num, obj, str, tagged, BOARD_NAME_MAX, type Check } from '@wobble/shared/protocol';

/**
 * Temporary client-local copy of the #1333 leaderboard wire contract (`GET /leaderboard`).
 * Replace the body with a re-export from `@wobble/shared/protocol` once #1333 lands.
 */

export interface LeaderboardRow { rank: number; name: string; country: string; rating: number; games: number; provisional: boolean; you: boolean }
export type LeaderboardMe =
  | { state: 'listed'; row: LeaderboardRow }
  | { state: 'hidden'; rating: number; games: number }
  | { state: 'no-entry'; rating: number; games: number }
  | { state: 'unrated' };
export interface LeaderboardReply { top: LeaderboardRow[]; me: LeaderboardMe; asOf: number }

export const LEADERBOARD_ROUTE = { method: 'GET', path: '/leaderboard' } as const;

const rating = num(0, 100_000), games = int(0);
const isRow: Check<LeaderboardRow> = obj<LeaderboardRow>({
  rank: int(1), name: str(1, BOARD_NAME_MAX), country: isBoardCountry, rating, games, provisional: bool, you: bool,
});
const isMe: Check<LeaderboardMe> = tagged<LeaderboardMe, 'state'>('state', {
  listed: obj({ state: lit('listed'), row: isRow }),
  hidden: obj({ state: lit('hidden'), rating, games }),
  'no-entry': obj({ state: lit('no-entry'), rating, games }),
  unrated: obj({ state: lit('unrated') }),
});
export const isLeaderboardReply: Check<LeaderboardReply> = obj<LeaderboardReply>({ top: list(isRow, 100), me: isMe, asOf: num(0) });
