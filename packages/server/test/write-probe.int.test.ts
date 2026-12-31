import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate, probeWrite } from '../src/db';

const url = process.env.DATABASE_URL;

// The write check of `/healthz` (#3155) against a real database: a read-only one must fail it.
describe.skipIf(!url)('3155 database write check', () => {
  let pool: pg.Pool;
  beforeAll(async () => { pool = new pg.Pool({ connectionString: url, max: 1 }); await migrate(pool); });
  afterAll(async () => { await pool.end(); });

  it('passes on a writable database, changes no row and fails on a read-only one', async () => {
    const rows = async () => (await pool.query('SELECT name, applied_at, xmin::text FROM schema_migrations ORDER BY name')).rows;
    const before = await rows();
    await probeWrite(pool);
    expect(await rows()).toEqual(before);
    await pool.query('SET default_transaction_read_only = on');
    await expect(probeWrite(pool)).rejects.toMatchObject({ code: '25006' });
  });
});
