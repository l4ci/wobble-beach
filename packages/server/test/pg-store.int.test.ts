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
    expect(Object.keys(r.rows[0]).sort()).toEqual(['account_id', 'cloud_revision', 'created_at', 'id', 'secret_hash']);
    expect(r.rows[0].account_id).toBeNull();
  });

  it('expires only old devices that have no account and no docs rows', async () => {
    const s = pgStore(pool);
    const old = await s.createDevice('old');
    const synced = await s.createDevice('old-synced');
    const tomb = await s.createDevice('old-tomb');
    await s.createDevice('fresh');
    await s.upsert(synced, [{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    await s.upsert(tomb, [{ key: 'streak:2', body: null, updatedAt: 1 }]);
    await pool.query("UPDATE devices SET created_at = now() - interval '40 days' WHERE id = ANY($1)", [[old, synced, tomb]]);
    expect(await s.expireUnusedDevices(Date.now() - 30 * 86_400_000)).toBe(1);
    expect(await s.deviceBySecretHash('old')).toBeNull();
    for (const h of ['old-synced', 'old-tomb', 'fresh']) expect(await s.deviceBySecretHash(h)).not.toBeNull();
  });

  it('keeps tombstones as rows with a null body', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    await s.upsert(dev, [{ key: 'streak:2', body: null, updatedAt: 5 }]);
    const r = await pool.query('SELECT body, updated_at FROM docs');
    expect(r.rows).toEqual([{ body: null, updated_at: '5' }]);
  });

  it('the store agrees with shared wins() on a tie/time/tombstone grid, including emoji vs U+E000-U+FFFF', async () => {
    const s = pgStore(pool);
    // '\u{1F600}' (surrogate pair, UTF-16 0xD83D...) vs '\uFF01' (0xFF01): UTF-16 order and UTF-8 byte order disagree here.
    const bodies: unknown[] = [null, { cur: 1, best: 1 }, { cur: 2, best: 2 }, { best: 2, cur: 1 }, { cur: 1, best: 2, x: 'é' }, { cur: 1, best: 2, x: 'z' },
      { cur: 1, best: 2, x: '\u{1F600}' }, { cur: 1, best: 2, x: '\uFF01' }];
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

  it('a push held open before COMMIT blocks the next push of the same device, so a pull chain sees both', async () => {
    let release!: () => void;
    const held = new Promise<void>(r => { release = r; });
    let entered!: () => void;
    const inside = new Promise<void>(r => { entered = r; });
    let first = true;
    const s = pgStore(pool, { beforeCommit: async () => { if (first) { first = false; entered(); await held; } } });
    const dev = await s.createDevice('h');
    const one = s.upsert(dev, [{ key: 'streak:1', body: { cur: 1, best: 1 }, updatedAt: 1 }]); // seq allocated, commit held
    await inside;
    const two = s.upsert(dev, [{ key: 'streak:2', body: { cur: 2, best: 2 }, updatedAt: 1 }]); // must wait for one
    await new Promise(r => setTimeout(r, 200)); // give two every chance to commit first if it could
    const early = await s.since(dev, 0, 10);
    expect(early.docs).toEqual([]); // two did not overtake one
    release();
    await Promise.all([one, two]);
    const p1 = await s.since(dev, early.cursor, 1);
    const p2 = await s.since(dev, p1.cursor, 10);
    expect([...p1.docs, ...p2.docs].map(d => d.key)).toEqual(['streak:1', 'streak:2']);
  });

  it('an accepted update takes a new seq, so it is pulled again', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    await s.upsert(dev, [{ key: 'streak:1', body: { cur: 1, best: 1 }, updatedAt: 1 }, { key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    const c = (await s.since(dev, 0, 10)).cursor;
    await s.upsert(dev, [{ key: 'streak:1', body: { cur: 2, best: 2 }, updatedAt: 2 }]);
    expect((await s.since(dev, c, 10)).docs).toEqual([{ key: 'streak:1', body: { cur: 2, best: 2 }, updatedAt: 2 }]);
  });

  it('concurrent pushes of the same key converge on the winner', async () => {
    const s = pgStore(pool);
    const dev = await s.createDevice('h');
    const docs: SyncDoc[] = [1, 2, 3, 4, 5, 6].map(n => ({ key: 'streak:1', body: { cur: n, best: n }, updatedAt: n }));
    await Promise.all(docs.map(d => s.upsert(dev, [d])));
    expect((await s.since(dev, 0, 10)).docs).toEqual([docs[5]]);
  });
});
