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
    expect(Object.keys(r.rows[0]).sort()).toEqual(['account_id', 'cloud_revision', 'created_at', 'id', 'last_active_at', 'referral_at', 'referral_code', 'secret_hash']);
    expect(r.rows[0]).toMatchObject({ account_id: null, referral_code: null, referral_at: null });
  });

  it('expires inactive guests with docs and tombstones, retaining active and linked devices', async () => {
    const s = pgStore(pool);
    const old = await s.createDevice('old');
    const synced = await s.createDevice('old-synced');
    const tomb = await s.createDevice('old-tomb');
    await s.createDevice('fresh');
    const active = await s.createDevice('active');
    const linked = await s.createDevice('linked');
    const account = (await pool.query<{ id: string }>("INSERT INTO accounts(email) VALUES('expiry@example.com') ON CONFLICT(email) DO UPDATE SET email=excluded.email RETURNING id")).rows[0]!.id;
    await pool.query('UPDATE devices SET account_id=$1 WHERE id=$2', [account, linked]);
    await s.upsert(synced, [{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    await s.upsert(tomb, [{ key: 'streak:2', body: null, updatedAt: 1 }]);
    await pool.query("UPDATE devices SET last_active_at = now() - interval '40 days' WHERE id = ANY($1)", [[old, synced, tomb, active, linked]]);
    expect(await s.deviceBySecretHash('active')).toBe(active);
    expect(await s.expireUnusedDevices(Date.now() - 30 * 86_400_000)).toBe(3);
    expect(await s.deviceBySecretHash('old')).toBeNull();
    for (const h of ['old-synced', 'old-tomb']) expect(await s.deviceBySecretHash(h)).toBeNull();
    for (const h of ['fresh', 'active', 'linked']) expect(await s.deviceBySecretHash(h)).not.toBeNull();
    expect((await pool.query('SELECT * FROM docs WHERE device_id=ANY($1)', [[synced, tomb]])).rowCount).toBe(0);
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

  /** A pool whose checked-out clients count their queries. */
  const counting = (): { pool: pg.Pool; queries: () => number } => {
    let n = 0;
    const seen = new WeakSet<object>();
    const wrapped = {
      connect: async () => {
        const client = await pool.connect();
        if (seen.has(client)) return client; // pooled clients come back: wrap each once
        seen.add(client);
        const query = client.query.bind(client) as (...a: unknown[]) => unknown;
        client.query = ((...a: unknown[]) => { n++; return query(...a); }) as typeof client.query;
        return client;
      },
      query: (...a: unknown[]) => { n++; return (pool.query as (...a: unknown[]) => unknown)(...a); },
    } as unknown as pg.Pool;
    return { pool: wrapped, queries: () => n };
  };
  const streaks = (count: number, at: number): SyncDoc[] => Array.from({ length: count }, (_, i) => ({ key: `streak:${i}`, body: { cur: at, best: at }, updatedAt: at }));

  it('817-828 a push uses the same number of queries for 1 and for 200 docs, inserts and updates alike', async () => {
    const c = counting(), s = pgStore(c.pool), dev = await s.createDevice('h');
    const cost = async (docs: SyncDoc[]): Promise<number> => { const before = c.queries(); await s.upsert(dev, docs, { maxDocs: 500, maxBytes: 1 << 20 }); return c.queries() - before; };
    const one = await cost(streaks(1, 1));
    expect(await cost(streaks(200, 2))).toBe(one); // 1 update + 199 inserts
    expect(await cost(streaks(200, 3))).toBe(one); // all updates
    expect((await s.since(dev, 0, 500)).docs).toEqual(streaks(200, 3));
  });

  it('828 a key twice in one push behaves as two sequential writes: the later winner is stored, a later loser is rejected with the first', async () => {
    const s = pgStore(pool), dev = await s.createDevice('h');
    const doc = (n: number, at: number): SyncDoc => ({ key: 'streak:1', body: { cur: n, best: n }, updatedAt: at });
    expect(await s.upsert(dev, [doc(1, 1), doc(2, 5)])).toEqual({ accepted: ['streak:1', 'streak:1'], rejected: [] });
    expect((await s.since(dev, 0, 10)).docs).toEqual([doc(2, 5)]);
    expect(await s.upsert(dev, [doc(3, 9), doc(4, 7)])).toEqual({ accepted: ['streak:1'], rejected: [doc(3, 9)] });
    expect((await s.since(dev, 0, 10)).docs).toEqual([doc(3, 9)]);
  });

  it('828 a push over the quota stores nothing, also when the writes are batched', async () => {
    const s = pgStore(pool), dev = await s.createDevice('h');
    await s.upsert(dev, streaks(2, 1));
    await expect(s.upsert(dev, [...streaks(2, 2), ...streaks(5, 2).slice(2)], { maxDocs: 4, maxBytes: 1 << 20 })).rejects.toThrow('quota');
    expect((await s.since(dev, 0, 10)).docs).toEqual(streaks(2, 1));
  });
});
