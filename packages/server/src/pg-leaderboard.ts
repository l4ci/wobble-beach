import type pg from 'pg';
import { LEADERBOARD_TOP } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { boardReply, type LeaderboardStore, type PlacedRow } from './leaderboard';

interface Row { rating: number | null; games: number | null; hidden: boolean; pos: number | null; rank: number | null; name: string | null; country: string | null; row_rating: number | null; row_games: number | null; you: boolean | null }

/**
 * One statement, so the top rows and the caller's standing come from one snapshot. `me` always yields one row; the listed rows
 * join onto it, so an empty board still answers the caller's standing (with null row columns). Every listed account is ranked
 * on each read (no index, no cache): ratings and entries hold one row per account, and the board is signed-in only.
 */
const BOARD = `
WITH listed AS (
  SELECT r.account_id, r.rating, r.games, e.name, e.country,
    rank() OVER (ORDER BY r.rating DESC)::int AS rank,
    row_number() OVER (ORDER BY r.rating DESC, r.games DESC, e.updated_at ASC, r.account_id ASC)::int AS pos
  FROM ratings r JOIN board_entries e ON e.account_id = r.account_id
  WHERE e.name IS NOT NULL AND NOT e.hidden
    AND NOT EXISTS (SELECT 1 FROM pending_account_deletions p WHERE p.account_id = r.account_id)
), me AS (
  SELECT r.rating, r.games, coalesce(e.hidden, false) AS hidden
  FROM (SELECT $1::uuid AS id) a LEFT JOIN ratings r ON r.account_id = a.id LEFT JOIN board_entries e ON e.account_id = a.id
)
SELECT me.rating, me.games, me.hidden, l.pos, l.rank, l.name, l.country, l.rating AS row_rating, l.games AS row_games, l.account_id = $1 AS you
FROM me LEFT JOIN (SELECT * FROM listed WHERE pos <= $2 OR account_id = $1) l ON true
ORDER BY l.pos`;

export function pgLeaderboardStore(pool: pg.Pool): LeaderboardStore {
  return {
    read(proof, device) {
      return withAccountTransaction(pool, proof, device, async client => {
        const asOf = proof.now();
        const rows = (await client.query<Row>(BOARD, [proof.accountId, LEADERBOARD_TOP])).rows;
        const me = rows[0]!;
        const placed = rows.flatMap((r): PlacedRow[] => r.pos === null ? [] : [{ pos: r.pos, rank: r.rank!, name: r.name!, country: r.country!, rating: r.row_rating!, games: r.row_games!, you: r.you === true }]);
        return boardReply(placed, { rating: me.rating === null ? null : { rating: me.rating, games: me.games! }, hidden: me.hidden }, asOf);
      }, 'share');
    },
  };
}
