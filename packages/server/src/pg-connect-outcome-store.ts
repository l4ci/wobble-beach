import type pg from 'pg';
import type { ConnectTimeBucket } from '@wobble/shared/protocol';
import { assertConnectOutcome, connectOutcomeCutoffDay, connectOutcomeDay, type ConnectOutcomeStore } from './connect-outcome-store';
/** The retention DELETE runs at most this often: it needs no sweep on every write. */
export const CONNECT_OUTCOME_PRUNE_EVERY_MS = 60 * 60 * 1000;
export function pgConnectOutcomeStore(pool: pg.Pool): ConnectOutcomeStore {
  let prunedAt = -Infinity;
  const purge = async (at: number): Promise<void> => { await pool.query('DELETE FROM connect_outcome_daily WHERE day < $1', [connectOutcomeCutoffDay(at)]); };
  return {
    purge,
    async record(at, kind, key, bucket) {
      assertConnectOutcome(kind, key, bucket);
      // One atomic upsert: concurrent records of one key add up.
      await pool.query(`INSERT INTO connect_outcome_daily(day,kind,key,bucket,count) VALUES($1,$2,$3,$4,1)
        ON CONFLICT(day,kind,key,bucket) DO UPDATE SET count=connect_outcome_daily.count+1`, [connectOutcomeDay(at), kind, key, bucket]);
      if (at - prunedAt >= CONNECT_OUTCOME_PRUNE_EVERY_MS) {
        prunedAt = at; // set first: a failing or slow sweep is not retried by every following write
        await purge(at).catch(() => { prunedAt = -Infinity; });
      }
    },
    async read(now) {
      const r = await pool.query<{ day: string; kind: 'failure' | 'success'; key: string; bucket: string; count: string }>(
        'SELECT day,kind,key,bucket,count FROM connect_outcome_daily WHERE day >= $1 AND day <= $2 ORDER BY day,kind,key,bucket', [connectOutcomeCutoffDay(now), connectOutcomeDay(now)]);
      return r.rows.map(x => ({ day: x.day, kind: x.kind, key: x.key, bucket: x.bucket as ConnectTimeBucket, count: Number(x.count) }));
    },
  };
}
