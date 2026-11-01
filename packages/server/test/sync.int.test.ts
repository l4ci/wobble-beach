import { createHash } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');

let pool: pg.Pool;
beforeAll(async () => { pool = createPool(url); await migrate(pool); await pool.query('TRUNCATE docs, devices CASCADE'); });
afterAll(async () => { await pool.end(); });

it('routes round trip over Postgres: push, stale push rejected, tombstone pulled, bad doc rejected', async () => {
  let n = 0;
  const app = await buildApp({
    store: pgStore(pool),
    hashSecret: s => createHash('sha256').update(s).digest('hex'),
    newSecret: () => `int-secret-${++n}`,
  });
  const reg = await app.inject({ method: 'POST', url: '/devices' });
  expect(reg.statusCode).toBe(201);
  const headers = { authorization: `Bearer ${reg.json<{ secret: string }>().secret}` };
  const stored = await pool.query('SELECT secret_hash FROM devices');
  expect(stored.rows[0].secret_hash).toBe(createHash('sha256').update('int-secret-1').digest('hex'));

  const post = (docs: unknown[]) => app.inject({ method: 'POST', url: '/sync', headers, payload: { docs } });
  const s5 = { key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 20 };
  expect((await post([s5])).json()).toEqual({ accepted: ['streak:2'], rejected: [] });
  const stale = await post([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 10 }, { key: 'streak:1', body: { cur: -1, best: 0 }, updatedAt: 1 }]);
  expect(stale.json()).toEqual({ accepted: [], rejected: [{ key: 'streak:1', body: { cur: -1, best: 0 }, updatedAt: 1 }, s5] });
  await post([{ key: 'streak:2', body: null, updatedAt: 30 }]);
  const pull = (await app.inject({ method: 'GET', url: '/sync?since=0', headers })).json<{ docs: unknown[] }>();
  expect(pull.docs).toEqual([{ key: 'streak:2', body: null, updatedAt: 30 }]);
  await app.close();
});
