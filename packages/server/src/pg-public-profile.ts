import type pg from 'pg';
import { liveAccount } from './pg-read-fence';
import type { PublicProfileStore } from './public-profile';

interface Row { account_id: string; name: string; country: string; xp: string | null; rating: number | null; games: number | null }

/**
 * One statement by the unique public id (#2325): a hidden or unpublished entry and an account whose deletion is pending answer no
 * row, exactly like an unknown id, so all of them cost the same index read. XP is the ledger balance of the entry's profile.
 */
const READ = `
SELECT e.account_id, e.name, e.country, b.xp, r.rating, r.games
FROM board_entries e
LEFT JOIN ledger_balances b ON b.account_id = e.account_id AND b.profile_id = e.profile_id
LEFT JOIN ratings r ON r.account_id = e.account_id
WHERE e.public_id = $1 AND e.name IS NOT NULL AND NOT e.hidden AND ${liveAccount('e.account_id')}`;

export function pgPublicProfileStore(pool: pg.Pool): PublicProfileStore {
  return {
    async read(publicId) {
      const r = (await pool.query<Row>(READ, [publicId])).rows[0];
      if (!r) return null;
      return { accountId: r.account_id, name: r.name, country: r.country, xp: r.xp === null ? 0 : Number(r.xp), rating: r.rating === null ? null : { rating: r.rating, games: r.games! } };
    },
  };
}
