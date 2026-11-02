import { wins } from '@wobble/shared';
import type pg from 'pg';
import { QuotaError, docBytes, type DocKey, type DocStore, type PushResult, type SyncDoc } from './store';

interface DocRow { key: string; body: string | null; updated_at: string; seq: string }

const toDoc = (r: DocRow): SyncDoc => ({
  key: r.key as DocKey,
  body: r.body === null ? null : (JSON.parse(r.body) as unknown),
  updatedAt: Number(r.updated_at),
});

export interface PgStoreOptions {
  /** Test hook: runs inside a push transaction right before COMMIT (used to hold a commit open). */
  beforeCommit?: (deviceId: string) => Promise<void>;
}

const NEXT_SEQ = "nextval(pg_get_serial_sequence('docs', 'seq'))";

export function pgStore(pool: pg.Pool, opts: PgStoreOptions = {}): DocStore {
  return {
    async createDevice(secretHash, maxDevices) {
      if (maxDevices === undefined) {
        const r = await pool.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
        return r.rows[0]!.id;
      }
      // Count and insert under one lock, so concurrent registrations cannot overshoot the bound together.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query("SELECT pg_advisory_xact_lock(hashtext('devices'))");
        const n = await client.query<{ n: string }>('SELECT count(*) AS n FROM devices');
        if (Number(n.rows[0]!.n) >= maxDevices) throw new QuotaError('device capacity reached');
        const r = await client.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
        await client.query('COMMIT');
        return r.rows[0]!.id;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },

    async deviceBySecretHash(hash) {
      const r = await pool.query<{ id: string }>('SELECT id FROM devices WHERE secret_hash = $1', [hash]);
      return r.rows[0]?.id ?? null;
    },

    /**
     * One transaction per push, serialised per device by a transaction-scoped advisory lock. Seqs of one device are
     * therefore allocated and committed in the same order, so a pull that has seen seq n never misses a smaller seq
     * committed later. LWW is decided by the shared `wins()` in TypeScript, the same function the client runs, so
     * client and server can never pick different winners (no second rule in SQL). An accepted update takes a new seq,
     * so it is pulled again.
     */
    async upsert(deviceId, docs, quota): Promise<PushResult> {
      const res: PushResult = { accepted: [], rejected: [] };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [deviceId]);
        // Totals of the device under the lock; each accepted write adjusts them. Over a bound: ROLLBACK, nothing stored.
        let count = 0, bytes = 0;
        if (quota) {
          const t = await client.query<{ n: string; b: string }>(
            'SELECT count(*) AS n, coalesce(sum(octet_length(key) + coalesce(octet_length(body), 0)), 0) AS b FROM docs WHERE device_id = $1', [deviceId],
          );
          count = Number(t.rows[0]!.n); bytes = Number(t.rows[0]!.b);
        }
        for (const d of docs) {
          const cur = await client.query<DocRow>(
            'SELECT key, body, updated_at, seq FROM docs WHERE device_id = $1 AND key = $2 FOR UPDATE', [deviceId, d.key],
          );
          const body = d.body === null ? null : JSON.stringify(d.body);
          const row = cur.rows[0];
          if (quota && (!row || wins(d, toDoc(row)))) {
            count += row ? 0 : 1;
            bytes += docBytes(d) - (row ? docBytes(toDoc(row)) : 0);
            if (count > quota.maxDocs || bytes > quota.maxBytes) throw new QuotaError('device quota exceeded');
          }
          if (!row) {
            await client.query('INSERT INTO docs (device_id, key, body, updated_at) VALUES ($1, $2, $3, $4)', [deviceId, d.key, body, d.updatedAt]);
          } else {
            const stored = toDoc(row);
            if (!wins(d, stored)) { res.rejected.push(stored); continue; }
            await client.query(
              `UPDATE docs SET body = $3, updated_at = $4, seq = ${NEXT_SEQ} WHERE device_id = $1 AND key = $2`,
              [deviceId, d.key, body, d.updatedAt],
            );
          }
          res.accepted.push(d.key);
        }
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

    async since(deviceId, cursor, limit) {
      const r = await pool.query<DocRow>(
        'SELECT key, body, updated_at, seq FROM docs WHERE device_id = $1 AND seq > $2 ORDER BY seq LIMIT $3',
        [deviceId, cursor, limit],
      );
      const last = r.rows[r.rows.length - 1];
      return { docs: r.rows.map(toDoc), cursor: last ? Number(last.seq) : cursor };
    },
  };
}
