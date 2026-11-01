import { wins } from '@wobble/shared';
import type pg from 'pg';
import type { DocKey, DocStore, PushResult, SyncDoc } from './store';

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
    async createDevice(secretHash) {
      const r = await pool.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
      return r.rows[0]!.id;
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
    async upsert(deviceId, docs): Promise<PushResult> {
      const res: PushResult = { accepted: [], rejected: [] };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [deviceId]);
        for (const d of docs) {
          const cur = await client.query<DocRow>(
            'SELECT key, body, updated_at, seq FROM docs WHERE device_id = $1 AND key = $2 FOR UPDATE', [deviceId, d.key],
          );
          const body = d.body === null ? null : JSON.stringify(d.body);
          const row = cur.rows[0];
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
