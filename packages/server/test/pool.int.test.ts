import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { DELETION_JOURNAL_LOCK } from '../src/deletion-store';
import { pgAuthStore } from '../src/pg-auth-store';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');

const errors: Error[] = [];
let pool: pg.Pool;
beforeAll(async () => { pool = createPool(url, e => errors.push(e)); await migrate(pool); });
afterAll(async () => { await pool.end(); });

describe('846 pool hardening against a real Postgres', () => {
  it('a backend killed under a checked-out client fails only that request and the process keeps running', async () => {
    const client = await pool.connect();
    const { rows } = await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    await pool.query('SELECT pg_terminate_backend($1)', [rows[0]!.pid]);
    await new Promise(r => setTimeout(r, 200)); // the error arrives while the client is checked out and idle
    await expect(client.query('SELECT 1')).rejects.toThrow();
    client.release(true);
    expect(errors.length).toBeGreaterThan(0); // reported through the client listener, not thrown
    expect((await pool.query('SELECT 1 AS ok')).rows[0].ok).toBe(1);
  });

  it('a request that cannot get a client in time fails with the connect timeout', async () => {
    const small = createPool(url, () => undefined, { max: 1, connectionTimeoutMs: 150, statementTimeoutMs: 30_000, lockTimeoutMs: 5_000 });
    const held = await small.connect();
    await expect(small.connect()).rejects.toThrow('timeout exceeded when trying to connect');
    held.release();
    await small.end();
  });

  it('the statement timeout cancels a long statement', async () => {
    const short = createPool(url, () => undefined, { max: 1, connectionTimeoutMs: 1000, statementTimeoutMs: 100, lockTimeoutMs: 5_000 });
    await expect(short.query('SELECT pg_sleep(2)')).rejects.toMatchObject({ code: '57014' });
    await short.end();
  });

  it('an auth request waiting on the deletion lock gives up after the lock timeout', async () => {
    const holder = await pool.connect();
    await holder.query('SELECT pg_advisory_lock($1)', [DELETION_JOURNAL_LOCK]);
    try {
      const auth = pgAuthStore(pool, { lockTimeoutMs: 150 });
      const started = Date.now();
      await expect(auth.issue({ hash: 'h', email: 'lock@example.com', accountId: null, expiresAt: Date.now() + 1000, requestHash: 'r' }, Date.now())).rejects.toMatchObject({ code: '55P03' });
      expect(Date.now() - started).toBeLessThan(3000);
      await expect(auth.issueDeletion('d', { accountId: '00000000-0000-0000-0000-000000000000', sessionHash: 's', now: Date.now }, Date.now() + 1000)).rejects.toMatchObject({ code: '55P03' });
    } finally {
      await holder.query('SELECT pg_advisory_unlock($1)', [DELETION_JOURNAL_LOCK]);
      holder.release();
    }
  });
});
