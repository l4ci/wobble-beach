import type pg from 'pg';
import type { RankedMode } from '@wobble/shared';
import { withAccountTransaction } from './pg-account-transaction';
import { liveAccount } from './pg-read-fence';
import { RATING_TABLE } from './pg-locks';
import type { LeaderboardStore, Listed } from './leaderboard';

interface Row { account_id: string; rating: number; games: number; at: string | number; name: string; country: string; last_ranked_at: string | number; public_id: string }
interface OwnRow { rating: number | null; games: number | null; hidden: boolean | null; country: string | null; last_ranked_at: string | null; listed: Row | null }

/**
 * The last ranked duel of the rating row `r` of `mode` (#1699): its last rated one (`updated_at`) or a later held one of that mode
 * (#2926), which writes only a `rating_changes` row. Read, never stored; the `rating_changes` primary key leads with the account.
 */
const lastRanked = (mode: RankedMode): string => `GREATEST(r.updated_at, (SELECT max(c.created_at) FROM rating_changes c WHERE c.account_id = r.account_id AND c.mode = '${mode}'))`;

const listedSql = (mode: RankedMode): string => `
SELECT r.account_id, r.rating, r.games, e.updated_at AS at, e.name, e.country, ${lastRanked(mode)} AS last_ranked_at, e.public_id
FROM ${RATING_TABLE[mode]} r JOIN board_entries e ON e.account_id = r.account_id
WHERE e.name IS NOT NULL AND NOT e.hidden
  AND ${liveAccount('r.account_id')}`;

/** The caller's rating and entry (its country hidden or not), and its listing under the same conditions as `listedSql` (one row, nulls when it has none). */
const ownSql = (mode: RankedMode): string => `
SELECT r.rating, r.games, e.hidden, e.country, ${lastRanked(mode)} AS last_ranked_at,
  (SELECT row_to_json(l) FROM (${listedSql(mode)} AND r.account_id = a.id) l) AS listed
FROM (SELECT $1::uuid AS id) a LEFT JOIN ${RATING_TABLE[mode]} r ON r.account_id = a.id LEFT JOIN board_entries e ON e.account_id = a.id`;

/** `updated_at` is a bigint of epoch ms: a string from a column, a number from `row_to_json`. */
const listed = (r: Row): Listed => ({ id: r.account_id, rating: r.rating, games: r.games, at: Number(r.at), name: r.name, country: r.country, lastRankedAt: Number(r.last_ranked_at), publicId: r.public_id });

/**
 * Every listed account in one statement, without a caller: `leaderboardReader` ranks it and keeps it for at most 30 s (#1411), so
 * the scan runs once per window, not once per read. The caller's own state is read on every call, by primary key, under the
 * session and device check.
 */
export function pgLeaderboardStore(pool: pg.Pool): LeaderboardStore {
  return {
    async listed(mode = 'classic') {
      return (await pool.query<Row>(listedSql(mode))).rows.map(listed);
    },
    own(proof, device, mode = 'classic') {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = (await client.query<OwnRow>(ownSql(mode), [proof.accountId])).rows[0]!;
        return { rating: me.rating === null ? null : { rating: me.rating, games: me.games! }, hidden: me.hidden ?? false, listed: me.listed && listed(me.listed), lastRankedAt: me.rating === null ? null : Number(me.last_ranked_at), country: me.country };
      }, 'share');
    },
  };
}
