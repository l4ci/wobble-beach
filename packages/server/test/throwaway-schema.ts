import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { afterAll, afterEach } from 'vitest';
import { createPool } from '../src/db';

/**
 * Throwaway schemas for the integration suite (#1504): `fresh()` creates an empty schema on the DATABASE_URL database and returns
 * a pool whose search_path holds only it, so migrate() and the stores see none of the suite's own tables. A schema, not a
 * database: DROP DATABASE forces a cluster-wide checkpoint that took up to 15 s under load (#1493).
 *
 * Call it once at the top of a test file. It registers the cleanup there: after each test it ends that test's pools and drops
 * its schemas, after the file it ends its own admin pool. Catalogue queries in a test filter on current_schema(), not 'public'.
 * migrate() takes a per-database advisory lock, so schemas of one database migrate one at a time (fileParallelism is off anyway).
 */
export function throwawaySchemas() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');
  let admin: pg.Pool | undefined;
  const schemaOf = new Map<pg.Pool, string>();
  afterEach(async () => {
    const owned = [...schemaOf]; schemaOf.clear();
    await Promise.all(owned.map(([pool]) => pool.end()));
    for (const name of new Set(owned.map(([, name]) => name))) await admin!.query(`DROP SCHEMA ${name} CASCADE`);
  });
  afterAll(async () => { await admin?.end(); });
  const poolOn = (name: string): pg.Pool => {
    const u = new URL(url); u.searchParams.set('options', `-c search_path=${name}`);
    const pool = createPool(u.toString()); schemaOf.set(pool, name);
    return pool;
  };
  return {
    /** A new empty schema with a pool bound to it; both go after the test. */
    async fresh(): Promise<pg.Pool> {
      const name = 'wobble_test_' + randomBytes(6).toString('hex');
      admin ??= createPool(url);
      await admin.query(`CREATE SCHEMA ${name}`);
      return poolOn(name);
    },
    /** A second pool on the schema of `pool`, which came from `fresh()`. */
    another(pool: pg.Pool): pg.Pool {
      const name = schemaOf.get(pool);
      if (!name) throw new Error('another(): the pool did not come from fresh() in this test');
      return poolOn(name);
    },
  };
}
