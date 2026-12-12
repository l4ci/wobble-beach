import type pg from 'pg';
import type { AccountCollection } from '@wobble/shared';
import { liveProfiles } from './account-save-view';
import { openingOf, type CutoverEpoch, type EconomyCutoverStore, type Opening } from './economy-cutover';
import { freezeBaseline } from './pg-achievement-progress';
import { closeQuestsAtOpening } from './pg-quest-ledger';
import { withTransaction } from './pg-transaction';
import { lockBalanceTable } from './pg-locks';
import { snapshotClaims } from './quest-ledger';
import { storedCollection } from './stored-save';

interface EpochRow { epoch: number; opened_at: string; closed_at: string | null; boundary_id: string }
interface OpeningRow { gold: string; xp: string; owned: string[]; gold_earned: string; reward_streak: string; reward_level: number; epoch: number; opened_at: string }

/** Arbitrary constant: serialises openings of several API replicas booting at once. */
const CUTOVER_LOCK = 710_037;

const epochOf = (r: EpochRow): CutoverEpoch =>
  ({ epoch: r.epoch, openedAt: Number(r.opened_at), closedAt: r.closed_at === null ? null : Number(r.closed_at), boundaryId: Number(r.boundary_id) });
const openingRow = (r: OpeningRow): Opening => ({
  gold: Number(r.gold), xp: Number(r.xp), owned: r.owned, goldEarned: Number(r.gold_earned), rewardStreak: Number(r.reward_streak), rewardLevel: r.reward_level,
  provenance: 'unverified', epoch: r.epoch, openedAt: Number(r.opened_at),
});

/** One transaction under the cutover lock; `run` gets the latest epoch, open or closed. */
async function underCutoverLock<T>(pool: pg.Pool, run: (client: pg.PoolClient, last: EpochRow | undefined) => Promise<T>): Promise<T> {
  return withTransaction(pool, async client => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [CUTOVER_LOCK]);
    const last = (await client.query<EpochRow>('SELECT * FROM economy_epochs ORDER BY epoch DESC LIMIT 1')).rows[0];
    return run(client, last);
  });
}

/**
 * The cutover on PostgreSQL (#1347 T1, migration 037). `open` is one transaction:
 *   1. an advisory lock, so a second replica waits and then finds the epoch;
 *   2. `ledger_balances` IN EXCLUSIVE MODE. Every path that writes ledger rows (settlement, shop, claims, podium) takes its
 *      balance rows first (lock order step 6, pg-locks.ts), so this waits for each one in flight to commit and keeps new
 *      ones out until COMMIT. The highest entry id read after it is an exact boundary, and a settlement that waited reads the
 *      epoch afterwards (`writePatch`), so a ticket issued before `opened_at` books `preopen`. Plain reads (the economy read)
 *      do not wait;
 *   3. epoch 1 with the boundary, one opening per live profile of every stored save, the balance rows replaced by the openings,
 *      and each profile's achievement baseline frozen (`freezeBaseline`) and the quests its snapshot already paid closed
 *      (`closeQuestsAtOpening`, #1531).
 * A fault rolls all of it back: no epoch, so the API stays closed.
 */
export function pgEconomyCutover(pool: pg.Pool): EconomyCutoverStore {
  return {
    async epoch() {
      const r = await pool.query<EpochRow>('SELECT * FROM economy_epochs WHERE closed_at IS NULL');
      return r.rows[0] ? epochOf(r.rows[0]) : null;
    },
    async opening(accountId, profileId) {
      const r = await pool.query<OpeningRow>(
        'SELECT o.* FROM economy_openings o JOIN economy_epochs e ON e.epoch = o.epoch AND e.closed_at IS NULL WHERE o.account_id=$1 AND o.profile_id=$2', [accountId, profileId]);
      return r.rows[0] ? openingRow(r.rows[0]) : null;
    },
    async open(at) {
      return underCutoverLock(pool, async (client, last) => {
        // One epoch only (Q7): an existing epoch, open or closed, is never followed by a second one here.
        if (last) return { epoch: last.epoch, opened: 0 };
        await lockBalanceTable(client, 'EXCLUSIVE');
        const boundary = (await client.query<{ b: string }>('SELECT COALESCE(MAX(id), 0) AS b FROM ledger_entries')).rows[0]!.b;
        await client.query('INSERT INTO economy_epochs(epoch, opened_at, boundary_id) VALUES(1, $1, $2)', [at, boundary]);
        // A profile without an opening has the fresh economy: no balance row, as before its first booking.
        await client.query('DELETE FROM ledger_balances');
        let opened = 0;
        const saves = await client.query<{ account_id: string; body: string }>('SELECT account_id, body FROM account_collections ORDER BY account_id');
        for (const save of saves.rows) {
          const collection = storedCollection(JSON.parse(save.body) as AccountCollection);
          for (const profileId of liveProfiles(collection)) {
            const { values: v, baseline } = openingOf(collection, profileId, at);
            await client.query(
              `INSERT INTO economy_openings(account_id, profile_id, epoch, gold, xp, owned, gold_earned, reward_streak, reward_level, provenance, opened_at)
               VALUES($1, $2, 1, $3, $4, $5::jsonb, $6, $7, $8, 'unverified', $9)`,
              [save.account_id, profileId, v.gold, v.xp, JSON.stringify(v.owned), v.goldEarned, v.rewardStreak, v.rewardLevel, at]);
            await client.query(
              'INSERT INTO ledger_balances(account_id, profile_id, gold, xp, gold_earned, reward_streak, reward_level, updated_at) VALUES($1, $2, $3, $4, $5, $6, $7, $8)',
              [save.account_id, profileId, v.gold, v.xp, v.goldEarned, v.rewardStreak, v.rewardLevel, at]);
            await freezeBaseline(client, save.account_id, profileId, baseline);
            await closeQuestsAtOpening(client, save.account_id, profileId, snapshotClaims(collection, profileId), at);
            opened++;
          }
        }
        return { epoch: 1, opened };
      });
    },
  };
}
