import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_POOL_CONFIG } from '../src/config';
import { createPool } from '../src/db';
import { dropDatabase } from './throwaway-database';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL required');
const admin = createPool(url);
afterAll(async () => { await admin.end(); });

describe('dropDatabase (#1782)', () => {
  it('drops the database even when the pool statement timeout is shorter than the drop', async () => {
    const name = 'wobble_drop_' + randomBytes(6).toString('hex');
    await admin.query(`CREATE DATABASE ${name}`);
    // 1 ms stands in for the 30 s default that DROP DATABASE's forced checkpoint outlasted under gate load.
    const tight = createPool(url, undefined, { ...DEFAULT_POOL_CONFIG, statementTimeoutMs: 1 });
    try {
      await expect(dropDatabase(tight, name)).resolves.toBeUndefined();
    } finally {
      await tight.end();
      await dropDatabase(admin, name);
    }
    expect((await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [name])).rowCount).toBe(0);
  }, 120_000); // late in the suite the forced checkpoint flushes every earlier test's writes
});
