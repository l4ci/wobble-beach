import type pg from 'pg';
import { withAccountTransaction } from './pg-account-transaction';
import { liveAccount } from './pg-read-fence';
import type { LeaderboardStore, Listed } from './leaderboard';

interface Row { account_id: string; rating: number; games: number; at: string | number; name: string; country: string; last_ranked_at: string | number; public_id: string }
interface OwnRow { rating: number | null; games: number | null; hidden: boolean | null; country: string | null; last_ranked_at: string | null; listed: Row | null }

/**
 * The last ranked duel of the `ratings` row `r` (#1699): its last rated one (`updated_at`) or a later held one, which writes only
 * a `rating_changes` row. Read, never stored; the `rating_changes` primary key leads with the account.
 */
const LAST_RANKED = 'GREATEST(r.updated_at, (SELECT max(c.created_at) FROM rating_changes c WHERE c.account_id = r.account_id))';

const LISTED = `
SELECT r.account_id, r.rating, r.games, e.updated_at AS at, e.name, e.country, ${LAST_RANKED} AS last_ranked_at, e.public_id
FROM ratings r JOIN board_entries e ON e.account_id = r.account_id
WHERE e.name IS NOT NULL AND NOT e.hidden
  AND ${liveAccount('r.account_id')}`;

/** The caller's rating and entry (its country hidden or not), and its listing under the same conditions as `LISTED` (one row, nulls when it has none). */
const OWN = `
SELECT r.rating, r.games, e.hidden, e.country, ${LAST_RANKED} AS last_ranked_at,
  (SELECT row_to_json(l) FROM (${LISTED} AND r.account_id = a.id) l) AS listed
FROM (SELECT $1::uuid AS id) a LEFT JOIN ratings r ON r.account_id = a.id LEFT JOIN board_entries e ON e.account_id = a.id`;

/** `updated_at` is a bigint of epoch ms: a string from a column, a number from `row_to_json`. */
const listed = (r: Row): Listed => ({ id: r.account_id, rating: r.rating, games: r.games, at: Number(r.at), name: r.name, country: r.country, lastRankedAt: Number(r.last_ranked_at), publicId: r.public_id });

/**
 * Every listed account in one statement, without a caller: `leaderboardReader` ranks it and keeps it for at most 30 s (#1411), so
 * the scan runs once per window, not once per read. The caller's own state is read on every call, by primary key, under the
 * session and device check.
 */
export function pgLeaderboardStore(pool: pg.Pool): LeaderboardStore {
  return {
    async listed() {
      return (await pool.query<Row>(LISTED)).rows.map(listed);
    },
    own(proof, device) {
      return withAccountTransaction(pool, proof, device, async client => {
        const me = (await client.query<OwnRow>(OWN, [proof.accountId])).rows[0]!;
        return { rating: me.rating === null ? null : { rating: me.rating, games: me.games! }, hidden: me.hidden ?? false, listed: me.listed && listed(me.listed), lastRankedAt: me.rating === null ? null : Number(me.last_ranked_at), country: me.country };
      }, 'share');
    },
  };
}
