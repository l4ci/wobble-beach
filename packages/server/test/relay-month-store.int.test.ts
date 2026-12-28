import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { memoryRelayMonthStore, pgRelayMonthStore } from '../src/relay-month-store';

let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });

const JAN = Date.UTC(2027, 0, 31, 23, 59), FEB = Date.UTC(2027, 1, 1);
it.each(['memory', 'postgres'])('3004 adds to one row a month, also from two servers at once (%s)', async kind => {
  await pool.query('TRUNCATE relay_month');
  const store = kind === 'memory' ? memoryRelayMonthStore() : pgRelayMonthStore(pool);
  expect(await store.read(JAN)).toBeNull();
  expect(await store.add(JAN, 0, 1e12)).toBe(0);
  await Promise.all(Array.from({ length: 10 }, () => store.add(JAN, 50e9, 1e12)));
  expect(await store.add(FEB, 7, 450e9)).toBe(7);
  expect(await store.read(JAN)).toEqual({ month: '2027-01', bytes: 500e9, limit: 1e12 });
  expect(await store.add(JAN, 1, 450e9)).toBe(500e9 + 1);
  expect(await store.read(JAN)).toMatchObject({ limit: 450e9 });
});
it('3004 the table holds totals only', async () => {
  const columns = await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='relay_month' ORDER BY ordinal_position");
  expect(columns.rows.map(r => r.column_name)).toEqual(['month', 'estimated_bytes', 'limit_bytes']);
  await expect(pool.query("INSERT INTO relay_month VALUES('2027-13',1,1)")).rejects.toThrow();
  await expect(pool.query("INSERT INTO relay_month VALUES('2027-12',-1,1)")).rejects.toThrow();
});
