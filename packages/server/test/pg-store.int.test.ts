import type pg from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { wins } from '@wobble/shared';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import type { SyncDoc } from '../src/store';
import { docStoreContract } from './doc-store-contract';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');

let pool: pg.Pool;
beforeAll(async () => { pool = createPool(url); await migrate(pool); });
afterAll(async () => { await pool.end(); });

async function reset(): Promise<void> {
  await pool.query('TRUNCATE docs, devices CASCADE');
}

docStoreContract('postgres', async () => { await reset(); return pgStore(pool); });

describe('postgres specifics', () => {
  beforeEach(reset);

  it('migrate is idempotent', async () => {
    expect(await migrate(pool)).toEqual([]);
    expect(await migrate(pool)).toEqual([]);
  });

  it('stores only the secret hash and leaves account_id empty', async () => {
    await pgStore(pool).createDevice('abc123hash');
    const r = await pool.query('SELECT * FROM devices');
    expect(Object.keys(r.rows[0]).sort()).toEqual(['account_id', 'created_at', 'id', 'secret_hash']);
    expect(r.rows[0].account_id).toBeNull();
  });

  it('keeps tombstones as rows with a null body', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    await s.upsert(dev, [{ key: 'streak:2', body: null, updatedAt: 5 }]);
    const r = await pool.query('SELECT body, updated_at FROM docs');
    expect(r.rows).toEqual([{ body: null, updated_at: '5' }]);
  });

  it('SQL condition agrees with shared wins() on a tie/time/tombstone grid', async () => {
    const s = pgStore(pool);
    const bodies: unknown[] = [null, { cur: 1, best: 1 }, { cur: 2, best: 2 }, { best: 2, cur: 1 }, { cur: 1, best: 2, x: 'é' }, { cur: 1, best: 2, x: 'z' }];
    const times = [1, 2];
    const grid: SyncDoc[] = [];
    for (const body of bodies) for (const updatedAt of times) grid.push({ key: 'streak:2', body, updatedAt });
    let n = 0;
    for (const stored of grid) {
      for (const incoming of grid) {
        const dev = await s.createDevice(`h${n++}`);
        await s.upsert(dev, [stored]);
        const r = await s.upsert(dev, [incoming]);
        expect(r.accepted.length === 1, `${JSON.stringify(stored)} <- ${JSON.stringify(incoming)}`).toBe(wins(incoming, stored));
      }
    }
  });

  it('seq is strictly increasing across updates (gaps allowed)', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    await s.upsert(dev, [{ key: 'streak:1', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    const c1 = (await s.since(dev, 0, 10)).cursor;
    await s.upsert(dev, [{ key: 'streak:1', body: { cur: 2, best: 2 }, updatedAt: 2 }]);
    const c2 = (await s.since(dev, 0, 10)).cursor;
    expect(c2).toBeGreaterThan(c1);
  });

  it('concurrent pushes of the same key converge on the winner', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    const docs: SyncDoc[] = [1, 2, 3, 4, 5, 6].map(n => ({ key: 'streak:1', body: { cur: n, best: n }, updatedAt: n }));
    await Promise.all(docs.map(d => s.upsert(dev, [d])));
    expect((await s.since(dev, 0, 10)).docs).toEqual([docs[5]]);
  });
});
