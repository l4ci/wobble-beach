import type pg from 'pg';
import type { DocKey, DocStore, PushResult, SyncDoc } from './store';

interface DocRow { key: string; body: string | null; updated_at: string; seq: string }

const toDoc = (r: DocRow): SyncDoc => ({
  key: r.key as DocKey,
  body: r.body === null ? null : (JSON.parse(r.body) as unknown),
  updatedAt: Number(r.updated_at),
});

/**
 * wins(incoming, stored) from @wobble/shared as SQL: newer updated_at wins; on a tie a body beats a
 * tombstone and the larger JSON text wins. "C" collation = byte order, independent of the DB locale.
 * Table alias `docs` is the stored row, `$3`/`$4` the incoming body/updated_at.
 */
const UPSERT = `
INSERT INTO docs (device_id, key, body, updated_at) VALUES ($1, $2, $3, $4)
ON CONFLICT (device_id, key) DO UPDATE
  SET body = EXCLUDED.body, updated_at = EXCLUDED.updated_at, seq = nextval(pg_get_serial_sequence('docs', 'seq'))
  WHERE EXCLUDED.updated_at > docs.updated_at
     OR (EXCLUDED.updated_at = docs.updated_at
         AND EXCLUDED.body IS NOT NULL
         AND (docs.body IS NULL OR EXCLUDED.body COLLATE "C" > docs.body COLLATE "C"))
RETURNING key`;

export function pgStore(pool: pg.Pool): DocStore {
  return {
    async createDevice(secretHash) {
      const r = await pool.query<{ id: string }>('INSERT INTO devices (secret_hash) VALUES ($1) RETURNING id', [secretHash]);
      return r.rows[0]!.id;
    },

    async deviceBySecretHash(hash) {
      const r = await pool.query<{ id: string }>('SELECT id FROM devices WHERE secret_hash = $1', [hash]);
      return r.rows[0]?.id ?? null;
    },

    async upsert(deviceId, docs): Promise<PushResult> {
      const res: PushResult = { accepted: [], rejected: [] };
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const d of docs) {
          const body = d.body === null ? null : JSON.stringify(d.body);
          const up = await client.query(UPSERT, [deviceId, d.key, body, d.updatedAt]);
          if (up.rowCount) { res.accepted.push(d.key); continue; }
          const cur = await client.query<DocRow>('SELECT key, body, updated_at, seq FROM docs WHERE device_id = $1 AND key = $2', [deviceId, d.key]);
          res.rejected.push(toDoc(cur.rows[0]!));
        }
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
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
