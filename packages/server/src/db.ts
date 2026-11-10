import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { DEFAULT_POOL_CONFIG, type PoolConfig } from './config';
import { describeError } from './error-log';

const MIGRATIONS_DIR = fileURLToPath(new URL('../migrations/', import.meta.url));
// Arbitrary constant: serialises concurrent starts (several api containers) around the migration run.
const LOCK_ID = 710_010;

/**
 * An idle client's error (server restart, network drop) is emitted on the pool. pg-pool removes that listener while a
 * client is checked out, so a connection that drops mid-request emits `error` on the client itself; each client gets
 * its own listener, or the process crashes. The request holding the client fails on its own query.
 */
export function createPool(connectionString: string, onError: (e: Error) => void = e => console.error(`pg pool error ${describeError(e)}`), config: PoolConfig = DEFAULT_POOL_CONFIG): pg.Pool {
  const pool = new pg.Pool({
    connectionString, max: config.max, connectionTimeoutMillis: config.connectionTimeoutMs, statement_timeout: config.statementTimeoutMs,
  });
  pool.on('error', onError);
  pool.on('connect', client => { client.on('error', onError); });
  return pool;
}

/** Apply migrations/*.sql in name order, once each. Safe to call on every start. */
export async function migrate(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SET statement_timeout = 0'); // a slow migration is not a stuck request
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    const done = new Set((await client.query<{ name: string }>('SELECT name FROM schema_migrations')).rows.map(r => r.name));
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = await readFile(dir + file, 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
      applied.push(file);
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    await client.query('RESET statement_timeout').catch(() => undefined);
    client.release();
  }
  return applied;
}
