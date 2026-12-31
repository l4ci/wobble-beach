import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { DEFAULT_POOL_CONFIG, type PoolConfig } from './config';
import { describeError } from './error-log';
import { inTransaction } from './pg-transaction';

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

/** A migration that cannot run: it failed, or an applied file changed. `file` names it; the database is unchanged by it. */
export class MigrationError extends Error {
  constructor(readonly file: string, message: string, options?: ErrorOptions) { super(`migration ${file}: ${message}`, options); this.name = 'MigrationError'; }
}

const checksum = (sql: string): string => createHash('sha256').update(sql).digest('hex');

/**
 * Apply migrations/*.sql in name order, once each. Safe to call on every start.
 * Each applied file's SHA-256 is stored. A file edited after it was applied stops the run before anything else
 * changes. Rows from before the checksum column existed get their checksum from the current file on the first run.
 */
export async function migrate(pool: pg.Pool, dir = MIGRATIONS_DIR): Promise<string[]> {
  const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort();
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SET statement_timeout = 0'); // a slow migration is not a stuck request
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
    await client.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text'); // nullable: an older image still inserts name only
    const done = new Map((await client.query<{ name: string; checksum: string | null }>('SELECT name, checksum FROM schema_migrations')).rows.map(r => [r.name, r.checksum]));
    const sqls = new Map<string, string>();
    for (const file of files) sqls.set(file, await readFile(dir + file, 'utf8'));
    for (const [file, stored] of done) {
      const sql = sqls.get(file);
      if (sql === undefined) continue; // applied by a newer image, not shipped in this one
      const current = checksum(sql);
      if (stored === null) await client.query('UPDATE schema_migrations SET checksum = $2 WHERE name = $1', [file, current]);
      else if (stored !== current) throw new MigrationError(file, `was edited after it was applied (stored ${stored.slice(0, 12)}, file ${current.slice(0, 12)}). Never edit an applied migration; add a new one.`);
    }
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = sqls.get(file)!;
      try {
        await inTransaction(client, async client => {
          await client.query(sql);
          await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [file, checksum(sql)]);
        });
      } catch (e) {
        throw new MigrationError(file, `failed, rolled back: ${describeError(e)}`, { cause: e });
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

/**
 * Server time (ms) at which the start mark of local tickets (migration 055, #2706) came to this database: `neverPlayable` trusts a
 * missing mark only from `START_MARK_MARGIN_MS` after it, because the old API still serves while a deploy migrates.
 */
export async function startMarkSince(client: Pick<pg.ClientBase, 'query'>): Promise<number> {
  const r = await client.query<{ at: string }>("SELECT ceil(extract(epoch FROM applied_at) * 1000)::bigint AS at FROM schema_migrations WHERE name='055_ticket_start_mark.sql'");
  if (!r.rows[0]) throw new Error('migration 055_ticket_start_mark.sql is not applied');
  return Number(r.rows[0].at);
}

/**
 * Proves that the database takes writes (#3155) and leaves no row. The UPDATE matches nothing, yet a read-only
 * database refuses it; the transaction id makes the commit write to disk. Both statements run as one transaction.
 */
export async function probeWrite(pool: Pick<pg.Pool, 'query'>): Promise<void> {
  await pool.query('UPDATE schema_migrations SET name = name WHERE false; SELECT pg_current_xact_id()');
}
