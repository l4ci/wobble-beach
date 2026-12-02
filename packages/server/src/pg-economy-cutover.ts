import type pg from 'pg';
import { careerStepIn } from './pg-match-store';
import type { AccountCollection } from '@wobble/shared';
import type { AccountBases } from './account-save-store';
import {
  addLate, closedSave, lateListing, lateRowsOf, liveProfiles, openingOf, serverWrittenBases, statsKeysOf,
  type CutoverEpoch, type EconomyCutoverStore, type LateRow, type LateWrite, type Opening,
} from './economy-cutover';
import { profileIdsOf, profileViews } from './economy-fence';
import type { LedgerSource } from './ledger';
import { pgAchievementClaimStore } from './pg-achievement-claims';
import { freezeBaseline } from './pg-achievement-progress';
import { pgLedgerStore } from './pg-ledger';
import { closeQuestsAtOpening } from './pg-quest-ledger';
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

interface LateCandidateRow { id: string; account_id: string; profile_id: string; ticket_id: string; source: LedgerSource; gold: string; xp: string; economy_version: number; booked_at: string; issued_at: string; opened: boolean; written_through_id: string | null }
interface SaveRow { account_id: string; body: string; growth_base: string | null }

/**
 * The rows after the epoch's boundary whose match ticket was issued while it was open, with the opening's `written_through_id`;
 * `lateRowsOf` labels them. A row without a match ticket (a purchase, a claim, a podium) is never late.
 */
async function lateRows(client: pg.PoolClient, e: EpochRow & { closed_at: string }): Promise<(LateRow & { maxId: number })[]> {
  const r = await client.query<LateCandidateRow>(
    `SELECT l.*, t.issued_at, o.account_id IS NOT NULL AS opened, o.written_through_id
       FROM ledger_entries l
       JOIN match_tickets t ON t.id = l.ticket_id
       LEFT JOIN economy_openings o ON o.account_id = l.account_id AND o.profile_id = l.profile_id AND o.epoch = $1
      WHERE l.id > $2 AND t.issued_at >= $3 AND t.issued_at < $4
      ORDER BY l.id`, [e.epoch, e.boundary_id, e.opened_at, e.closed_at]);
  return lateRowsOf(r.rows.map(x => ({
    id: Number(x.id), issuedAt: Number(x.issued_at), opened: x.opened, writtenThrough: x.written_through_id === null ? null : Number(x.written_through_id),
    entry: { ticketId: x.ticket_id, accountId: x.account_id, profileId: x.profile_id, source: x.source, gold: Number(x.gold), xp: Number(x.xp), economyVersion: x.economy_version, bookedAt: Number(x.booked_at) },
  })), { openedAt: Number(e.opened_at), closedAt: Number(e.closed_at) });
}

/** One transaction under the cutover lock; `run` gets the latest epoch, open or closed. */
async function underCutoverLock<T>(pool: pg.Pool, run: (client: pg.PoolClient, last: EpochRow | undefined) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [CUTOVER_LOCK]);
    const last = (await client.query<EpochRow>('SELECT * FROM economy_epochs ORDER BY epoch DESC LIMIT 1')).rows[0];
    const out = await run(client, last);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
  }
}
const putSave = (client: pg.PoolClient, save: SaveRow, body: unknown, bases: AccountBases) =>
  client.query('UPDATE account_collections SET body=$2, revision=revision+1, growth_base=$3 WHERE account_id=$1', [save.account_id, JSON.stringify(body), JSON.stringify(bases)]);
const basesOf = (save: SaveRow): AccountBases => (save.growth_base ? JSON.parse(save.growth_base) as AccountBases : {});

/**
 * The cutover on PostgreSQL (#1347 T1, migration 037). `open` is one transaction:
 *   1. an advisory lock, so a second replica waits and then finds the epoch;
 *   2. `ledger_balances` IN EXCLUSIVE MODE. Every path that writes ledger rows (settlement, shop, claims, podium) takes its
 *      balance rows first (lock order step 6, pg-match-store.ts), so this waits for each one in flight to commit and keeps new
 *      ones out until COMMIT. The highest entry id read after it is an exact boundary, and a settlement that waited reads the
 *      epoch afterwards (`bookSettled`), so a ticket issued before `opened_at` books `preopen`. Plain reads (the economy read)
 *      do not wait;
 *   3. epoch 1 with the boundary, one opening per live profile of every stored save, the balance rows replaced by the openings,
 *      and each profile's achievement baseline frozen (`freezeBaseline`) and the quests its snapshot already paid closed
 *      (`closeQuestsAtOpening`, #1531).
 * A fault rolls all of it back: no epoch, so the API stays closed.
 */
export function pgEconomyCutover(pool: pg.Pool): EconomyCutoverStore {
  // The close reads the server's views as the save fence does (T2), through the pool: the economy read sees the open epoch.
  const readers = { ledger: pgLedgerStore(pool), achievements: pgAchievementClaimStore(pool), matches: { careerStep: (accountId: string, profileId: string) => careerStepIn(pool, accountId, profileId) } };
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
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1)', [CUTOVER_LOCK]);
        // One epoch only (Q7): an existing epoch, open or closed, is never followed by a second one here.
        const last = (await client.query<EpochRow>('SELECT * FROM economy_epochs ORDER BY epoch DESC LIMIT 1')).rows[0];
        if (last) { await client.query('COMMIT'); return { epoch: last.epoch, opened: 0 }; }
        await client.query('LOCK TABLE ledger_balances IN EXCLUSIVE MODE');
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
        await client.query('COMMIT');
        return { epoch: 1, opened };
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    // The rollback (#1532), one transaction: the balance lock keeps every booking out (as at the opening), so the highest entry
    // id is exact and the views, read through the pool while the epoch is still open, hold every row up to it and none after.
    // The saves are locked and written as stored, with only the fenced fields changed.
    async close(at) {
      return underCutoverLock(pool, async (client, last) => {
        if (!last || last.closed_at !== null) return null;
        await client.query('LOCK TABLE ledger_balances IN EXCLUSIVE MODE');
        const through = (await client.query<{ b: string }>('SELECT COALESCE(MAX(id), 0) AS b FROM ledger_entries')).rows[0]!.b;
        const saves = await client.query<SaveRow>('SELECT account_id, body, growth_base FROM account_collections ORDER BY account_id FOR UPDATE');
        let written = 0;
        for (const save of saves.rows) {
          const stored = JSON.parse(save.body) as AccountCollection, next = closedSave(stored, await profileViews(readers, save.account_id, profileIdsOf(stored)));
          if (!next) continue;
          await putSave(client, save, next, serverWrittenBases(basesOf(save), next, statsKeysOf(next), at));
          written++;
        }
        await client.query('UPDATE economy_openings SET written_through_id=$2 WHERE epoch=$1', [last.epoch, through]);
        await client.query('UPDATE economy_epochs SET closed_at=$2 WHERE epoch=$1', [last.epoch, at]);
        return { epoch: last.epoch, written };
      });
    },
    async late() {
      return underCutoverLock(pool, async (client, last) => (last && last.closed_at !== null ? lateListing(await lateRows(client, { ...last, closed_at: last.closed_at })) : []));
    },
    // The late write-back (#1347 Q6): the balance lock again, so no late row commits between the listing and the marks.
    async writeLate(at) {
      return underCutoverLock(pool, async (client, last) => {
        const out: LateWrite = { written: 0, skipped: 0, gold: 0, xp: 0 };
        if (!last) return out;
        if (last.closed_at === null) throw new Error(`epoch ${last.epoch} is open: late rows exist only after the rollback closed it`);
        await client.query('LOCK TABLE ledger_balances IN EXCLUSIVE MODE');
        const due = (await lateRows(client, { ...last, closed_at: last.closed_at })).filter(r => r.label === 'late');
        for (const accountId of [...new Set(due.map(r => r.accountId))]) {
          const save = (await client.query<SaveRow>('SELECT account_id, body, growth_base FROM account_collections WHERE account_id=$1 FOR UPDATE', [accountId])).rows[0];
          let body = save ? JSON.parse(save.body) as AccountCollection : null;
          const keys: string[] = [];
          for (const row of due.filter(r => r.accountId === accountId)) {
            const next = body ? addLate(body, row.profileId, row.gold, row.xp) : null;
            if (!next) { out.skipped++; continue; }
            body = next; keys.push(`stats:${row.profileId}`);
            out.written++; out.gold += row.gold; out.xp += row.xp;
            await client.query('UPDATE economy_openings SET written_through_id=$4 WHERE account_id=$1 AND profile_id=$2 AND epoch=$3', [accountId, row.profileId, last.epoch, row.maxId]);
          }
          if (save && body && keys.length) await putSave(client, save, body, serverWrittenBases(basesOf(save), body, keys, at));
        }
        return out;
      });
    },
  };
}
