import type pg from 'pg';

/**
 * Drops a throwaway database that a restore test created (#1782). DROP DATABASE forces a cluster-wide checkpoint (#1493) that
 * outlasted the pool's 30 s statement timeout under gate load, so it runs on its own connection without that timeout. The
 * connection is destroyed afterwards, so the lifted timeout never returns to the pool. WITH (FORCE) ends any session still open.
 */
export async function dropDatabase(admin: pg.Pool, name: string): Promise<void> {
  const client = await admin.connect();
  try {
    await client.query('SET statement_timeout = 0');
    await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  } finally {
    client.release(true);
  }
}
