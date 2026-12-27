import type pg from 'pg';

/** Estimated relay traffic of one UTC month (#3004). Relay access is stopped in it once `bytes >= limit`. */
export interface RelayMonth { month: string; bytes: number; limit: number }
export interface RelayMonthStore {
  /** Adds `bytes` (negative: gives back) to the month of `at` and returns its sum, never below 0; 0 only reads it. Creates the row. The limit in force is stored beside the sum. */
  add(at: number, bytes: number, limit: number): Promise<number>;
  /** The month of `at`; null before the first `add` in it. */
  read(at: number): Promise<RelayMonth | null>;
}
export const relayMonthOf = (at: number): string => new Date(at).toISOString().slice(0, 7);

export function memoryRelayMonthStore(): RelayMonthStore {
  const rows = new Map<string, RelayMonth>();
  return {
    async add(at, bytes, limit) {
      const month = relayMonthOf(at), sum = Math.max(0, (rows.get(month)?.bytes ?? 0) + bytes);
      rows.set(month, { month, bytes: sum, limit });
      return sum;
    },
    async read(at) { return rows.get(relayMonthOf(at)) ?? null; },
  };
}

export function pgRelayMonthStore(pool: pg.Pool): RelayMonthStore {
  return {
    async add(at, bytes, limit) {
      // One atomic upsert of a difference: an old and a new API container that overlap in a deploy both count.
      const r = await pool.query<{ sum: string }>(`INSERT INTO relay_month(month,estimated_bytes,limit_bytes) VALUES($1,GREATEST($2::bigint,0),$3)
        ON CONFLICT(month) DO UPDATE SET estimated_bytes=GREATEST(relay_month.estimated_bytes+$2,0), limit_bytes=$3 RETURNING estimated_bytes AS sum`, [relayMonthOf(at), bytes, limit]);
      return Number(r.rows[0]!.sum);
    },
    async read(at) {
      const r = await pool.query<{ month: string; estimated_bytes: string; limit_bytes: string }>('SELECT month,estimated_bytes,limit_bytes FROM relay_month WHERE month=$1', [relayMonthOf(at)]);
      const row = r.rows[0];
      return row ? { month: row.month, bytes: Number(row.estimated_bytes), limit: Number(row.limit_bytes) } : null;
    },
  };
}
