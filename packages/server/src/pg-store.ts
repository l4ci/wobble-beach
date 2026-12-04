import { storedDoc } from './stored-save';
import { pgReplayStore } from './pg-replay-store';
import { pgBoardEntryStore } from './pg-board-entry-store';
import { pgMatchStore } from './pg-match-store';
import { pgLedgerStore } from './pg-ledger';
import { pgRatingStore } from './pg-rating';
import { pgEndingCountStore } from './pg-ending-counts';
import { pgLeaderboardStore } from './pg-leaderboard';
import { pgQuestStore } from './pg-quest-ledger';
import { pgShopStore } from './pg-shop';
import { pgAchievementClaimStore } from './pg-achievement-claims';
import { pgTournamentStore } from './pg-tournaments';
import { pgAdminStore } from './pg-admin-store';
import { pgEconomyCutover } from './pg-economy-cutover';
import { pgReferralStore } from './pg-referral-store';
import { wins } from '@wobble/shared';
import type pg from 'pg';
import { pgAccountSaves, type AccountTransactionOptions } from './pg-account-saves';
import { pgDeletions } from './pg-deletion-store';
import { liveAccount, liveDevice } from './pg-read-fence';
import { AccountSaveError } from './account-save-store';
import { QuotaError, CloudDeletedError, CloudUnavailableError, docBytes, type DocKey, type DocStore, type GrowthBase, type GrowthGuard, type StoreResult, type SyncDoc } from './store';

interface DocRow { key: string; body: string | null; updated_at: string; seq: string; growth_base?: string | null }

const toDoc = (r: DocRow): SyncDoc => ({
  key: r.key as DocKey,
  body: r.body === null ? null : (JSON.parse(r.body) as unknown),
  updatedAt: Number(r.updated_at),
});

export interface PgStoreOptions extends AccountTransactionOptions {
  /** MatchConfig economy switch; referral rewards wait for this and an open epoch. */
  economyLive?: boolean;
  /** Test hook: runs inside a push transaction right before COMMIT (used to hold a commit open). */
  beforeCommit?: (deviceId: string) => Promise<void>;
}

const NEXT_SEQ = "nextval(pg_get_serial_sequence('docs', 'seq'))";

export function pgStore(pool: pg.Pool, opts: PgStoreOptions = {}): DocStore {
  // Invite friends (#1703): the payout runs after each settlement that booked, in a transaction of its own.
  const referrals = pgReferralStore(pool, opts.referral, opts);
  return {
    admin: pgAdminStore(pool),
    replays: pgReplayStore(pool),
    boardEntries: pgBoardEntryStore(pool),
    matches: pgMatchStore(pool, async (accounts, at) => { for (const id of accounts) await referrals.payoutIfDue(id, at); }, opts),
    ledger: pgLedgerStore(pool),
    ratings: pgRatingStore(pool),
    endings: pgEndingCountStore(pool),
    leaderboard: pgLeaderboardStore(pool),
    quests: pgQuestStore(pool),
    shop: pgShopStore(pool),
    achievements: pgAchievementClaimStore(pool),
    tournaments: pgTournamentStore(pool),
    cutover: pgEconomyCutover(pool),
    referrals,
    accounts: pgAccountSaves(pool,opts),
    deletions: pgDeletions(pool),
    async createDevice(secretHash, maxDevices, onCount) {
      if((await pool.query('SELECT token_hash FROM revoked_device_tokens WHERE token_hash=$1',[secretHash])).rowCount)throw new CloudDeletedError();
      if (maxDevices === undefined && !onCount) {
        const r = await pool.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
        return r.rows[0]!.id;
      }
      // Count and insert under one lock, so concurrent registrations cannot overshoot the bound together.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('devices'))");
        const n = await client.query<{ n: string }>('SELECT count(*) AS n FROM devices');
        if (maxDevices !== undefined && Number(n.rows[0]!.n) >= maxDevices) throw new QuotaError('device capacity reached');
        const r = await client.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
        await client.query('COMMIT');
        onCount?.(Number(n.rows[0]!.n) + 1);
        return r.rows[0]!.id;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },

    async expireUnusedDevices(inactiveBefore) {
      // DELETE rechecks the locked device row against concurrent activity/linking; docs cascade.
      const r = await pool.query('DELETE FROM devices d WHERE d.account_id IS NULL AND d.last_active_at <= to_timestamp($1::double precision / 1000)', [inactiveBefore]);
      return r.rowCount ?? 0;
    },

    async deviceBySecretHash(hash) {
      // Renew guests first, then read the deletion fence in a fresh snapshot after any row-lock wait.
      await pool.query('UPDATE devices SET last_active_at=GREATEST(last_active_at,clock_timestamp()) WHERE secret_hash=$1 AND account_id IS NULL', [hash]);
      // One MVCC snapshot: deletion cannot fall between a deny lookup and a missing-device lookup.
      const r=await pool.query<{id:string|null;revoked:boolean;pending:boolean}>(`SELECT
        (SELECT id FROM devices WHERE secret_hash=$1) AS id,
        NOT ${liveDevice('$1')} AS revoked,
        EXISTS(SELECT 1 FROM devices d WHERE d.secret_hash=$1 AND NOT ${liveAccount('d.account_id')}) AS pending`,[hash]);
      const row=r.rows[0];if(!row)throw new Error('device lookup returned no row');if(row.revoked)throw new CloudDeletedError();if(row.pending)throw new CloudUnavailableError();return row.id;
    },

    /**
     * One transaction per push, serialised per device by a transaction-scoped advisory lock. Seqs of one device are
     * therefore allocated and committed in the same order, so a pull that has seen seq n never misses a smaller seq
     * committed later. LWW is decided by the shared `wins()` in TypeScript, the same function the client runs, so
     * client and server can never pick different winners (no second rule in SQL). An accepted update takes a new seq,
     * so it is pulled again.
     */
    async upsert(deviceId, docs, quota, guard?: GrowthGuard): Promise<StoreResult> {
      const res: StoreResult = { accepted: [], rejected: [] };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [deviceId]);
        const device=await client.query<{account_id:string|null}>('SELECT account_id FROM devices WHERE id=$1 FOR UPDATE',[deviceId]);
        if(!device.rowCount)throw new CloudDeletedError();
        if(device.rows[0]?.account_id)throw new AccountSaveError('account-linked');
        // Totals of the device under the lock; each accepted write adjusts them. Over a bound: ROLLBACK, nothing stored.
        let count = 0, bytes = 0;
        if (quota) {
          const t = await client.query<{ n: string; b: string }>(
            'SELECT count(*) AS n, coalesce(sum(octet_length(key) + coalesce(octet_length(body), 0)), 0) AS b FROM docs WHERE device_id = $1', [deviceId],
          );
          count = Number(t.rows[0]!.n); bytes = Number(t.rows[0]!.b);
        }
        // One locked read of every pushed key, then LWW and quota in memory, then one write: the query count does not depend on the push size.
        const stored = new Map<string, SyncDoc>();
        const bases = new Map<string, GrowthBase | null>(); // growth baseline per key, as stored and as accepted
        if (docs.length) {
          const cur = await client.query<DocRow>(
            'SELECT key, body, updated_at, seq, growth_base FROM docs WHERE device_id = $1 AND key = ANY($2::text[]) FOR UPDATE', [deviceId, docs.map(d => d.key)],
          );
          for (const r of cur.rows) { stored.set(r.key, toDoc(r)); if (r.growth_base) bases.set(r.key, JSON.parse(r.growth_base) as GrowthBase); }
        }
        const writes = new Map<string, SyncDoc>(); // last accepted doc per key, in first-accepted order
        for (const d of docs) {
          const row = stored.get(d.key);
          if (row && !wins(d, row)) { res.rejected.push(storedDoc(row)); continue; }
          const base = guard ? guard(d, bases.get(d.key) ?? null) : null;
          if (base === false) continue; // refused by the growth guard: the route reports it
          if (quota) {
            count += row ? 0 : 1;
            bytes += docBytes(d) - (row ? docBytes(row) : 0);
            if (count > quota.maxDocs || bytes > quota.maxBytes) throw new QuotaError('device quota exceeded');
          }
          bases.set(d.key, base);
          stored.set(d.key, d); writes.set(d.key, d); // a later duplicate key in the same push sees this one, as before
          res.accepted.push(d.key);
        }
        if (writes.size) {
          const w = [...writes.values()];
          await client.query(
            `INSERT INTO docs (device_id, key, body, updated_at, growth_base)
             SELECT $1, t.k, t.b, t.u, t.g FROM unnest($2::text[], $3::text[], $4::bigint[], $5::text[]) WITH ORDINALITY AS t(k, b, u, g, o) ORDER BY t.o
             ON CONFLICT (device_id, key) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at, growth_base = excluded.growth_base, seq = ${NEXT_SEQ}`,
            [deviceId, w.map(d => d.key), w.map(d => d.body === null ? null : JSON.stringify(d.body)), w.map(d => d.updatedAt), w.map(d => { const b = bases.get(d.key); return b ? JSON.stringify(b) : null; })],
          );
        }
        if(res.accepted.length)await client.query('UPDATE devices SET cloud_revision=cloud_revision+1 WHERE id=$1',[deviceId]);
        await opts.beforeCommit?.(deviceId);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
      return res;
    },

    async current(deviceId, keys) {
      if (!keys.length) return [];
      const r = await pool.query<DocRow>('SELECT key, body, updated_at, seq FROM docs WHERE device_id = $1 AND key = ANY($2::text[])', [deviceId, keys]);
      return r.rows.map(row => storedDoc(toDoc(row)));
    },
    async since(deviceId, cursor, limit) {
      // One statement: the owner check and the page come from the same snapshot. A device without docs in range yields one row with a null key.
      const r = await pool.query<DocRow & { account_id: string | null }>(
        `SELECT d.account_id, x.key, x.body, x.updated_at, x.seq FROM devices d
         LEFT JOIN LATERAL (SELECT key, body, updated_at, seq FROM docs WHERE device_id = d.id AND seq > $2 ORDER BY seq LIMIT $3) x ON true
         WHERE d.id = $1 ORDER BY x.seq`,
        [deviceId, cursor, limit],
      );
      if (!r.rowCount) throw new CloudDeletedError();
      if (r.rows[0]!.account_id) throw new AccountSaveError('account-linked');
      const rows = r.rows.filter(row => row.key !== null);
      const last = rows[rows.length - 1];
      return { docs: rows.map(row => storedDoc(toDoc(row))), cursor: last ? Number(last.seq) : cursor };
    },
  };
}
