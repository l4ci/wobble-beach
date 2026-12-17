import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgConnectOutcomeStore } from '../src/pg-connect-outcome-store';
import { connectOutcomeStoreContract } from './connect-outcome-store-contract';
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE connect_outcome_daily');
const rowCount = async () => (await pool.query('SELECT count(*)::int AS n FROM connect_outcome_daily')).rows[0].n as number;
connectOutcomeStoreContract('postgres', async () => { await clean(); return { store: pgConnectOutcomeStore(pool), rowCount }; });
describe('2581 postgres connect outcome table', () => {
  it('rejects a kind, bucket or day outside the closed shapes even when written directly', async () => {
    await clean();
    const insert = (day: string, kind: string, key: string, bucket: string) => pool.query('INSERT INTO connect_outcome_daily(day,kind,key,bucket,count) VALUES($1,$2,$3,$4,1)', [day, kind, key, bucket]);
    await expect(insert('2026-12-17', 'other', 'host', 'lt1s')).rejects.toThrow();
    await expect(insert('2026-12-17', 'success', 'host', '1234ms')).rejects.toThrow();
    await expect(insert('2026-12-17T12:00', 'success', 'host', 'lt1s')).rejects.toThrow();
    await expect(insert('2026-12-17', 'success', 'x'.repeat(25), 'lt1s')).rejects.toThrow();
    expect(await rowCount()).toBe(0);
  });
  it('054 only adds a table and reruns without effect', async () => {
    expect(await migrate(pool)).toEqual([]);
    expect((await pool.query('SELECT to_regclass($1) AS r', ['connect_outcome_daily'])).rows[0].r).toBe('connect_outcome_daily');
    expect((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='connect_outcome_daily' ORDER BY ordinal_position")).rows.map(r => r.column_name)).toEqual(['day', 'kind', 'key', 'bucket', 'count']);
  });
});
