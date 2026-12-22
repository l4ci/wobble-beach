import type pg from 'pg';

/** Moves the time migration 055 was applied, from which the store reads an open local ticket without a start mark as unplayed (#2779). */
export async function setStartMarkSince(pool: pg.Pool, at: number): Promise<void> {
  const r = await pool.query("UPDATE schema_migrations SET applied_at=to_timestamp($1::bigint / 1000.0) WHERE name='055_ticket_start_mark.sql'", [at]);
  if (r.rowCount !== 1) throw new Error('migration 055 is not applied');
}
