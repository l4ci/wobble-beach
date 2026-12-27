import type pg from 'pg';
import { liveAccount } from './pg-read-fence';
import type { ProfileLook } from '@wobble/shared';
import { seenByStranger, type PublicProfileStore } from './public-profile';
import { publicStatsOf } from './achievement-progress';
import { progressRowOf, type ProgressColumns } from './pg-achievement-progress';
import { storedLook, storedVisibilitySql } from './pg-board-entry-store';

interface Row extends ProgressColumns { account_id: string; visibility: 'public' | 'friends'; name: string; country: string; xp: string | null; rating: number | null; games: number | null; turbo_rating: number | null; turbo_games: number | null; look: unknown }

/** The entry `e` is a profile a read finds: published, not private, and its account not in a pending deletion. The one condition of both reads. */
const READABLE = `e.name IS NOT NULL AND ${storedVisibilitySql('e')} <> 'private' AND ${liveAccount('e.account_id')}`;

/**
 * One statement by the unique public id (#2325): a private or unpublished entry (a Friends one reads with its visibility, #2326) and an account whose deletion is pending answer no
 * row, exactly like an unknown id, so all of them cost the same index read. XP is the ledger balance of the entry's profile, the
 * statistics its achievement progress row (T2).
 */
const READ = `
SELECT e.account_id, ${storedVisibilitySql('e')} AS visibility, e.name, e.country, e.look, b.xp, r.rating, r.games, tr.rating AS turbo_rating, tr.games AS turbo_games,
  p.counters, p.counted_through, p.counted_through_id, p.baseline_stats, p.baseline_inventory, p.baseline_claims, p.baseline_at
FROM board_entries e
LEFT JOIN ledger_balances b ON b.account_id = e.account_id AND b.profile_id = e.profile_id
LEFT JOIN ratings r ON r.account_id = e.account_id
LEFT JOIN turbo_ratings tr ON tr.account_id = e.account_id
LEFT JOIN achievement_progress p ON p.account_id = e.account_id AND p.profile_id = e.profile_id
WHERE e.public_id = $1 AND ${READABLE}`;

/** Several profiles by the same unique index, only what decides over a look (#2936). */
const LOOKS = `SELECT e.public_id, ${storedVisibilitySql('e')} AS visibility, e.look FROM board_entries e WHERE e.public_id = ANY($1::text[]) AND ${READABLE}`;

export function pgPublicProfileStore(pool: pg.Pool): PublicProfileStore {
  return {
    async read(publicId) {
      const r = (await pool.query<Row>(READ, [publicId])).rows[0];
      if (!r) return null;
      return {
        accountId: r.account_id, visibility: r.visibility, name: r.name, country: r.country, xp: r.xp === null ? 0 : Number(r.xp), rating: r.rating === null ? null : { rating: r.rating, games: r.games! },
        turbo: r.turbo_rating === null ? null : { rating: r.turbo_rating, games: r.turbo_games! },
        look: storedLook(r.look), stats: publicStatsOf(progressRowOf(r)),
      };
    },
    async strangerLooks(publicIds) {
      const looks = new Map<string, ProfileLook>();
      if (!publicIds.length) return looks;
      for (const r of (await pool.query<Pick<Row, 'visibility' | 'look'> & { public_id: string }>(LOOKS, [publicIds])).rows) {
        const look = storedLook(r.look);
        if (look && seenByStranger(r.visibility)) looks.set(r.public_id, look);
      }
      return looks;
    },
    async publicIdOf(accountId) {
      const r = (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id = $1 AND profile_id IS NOT NULL', [accountId])).rows[0];
      return r?.public_id ?? null;
    },
  };
}
