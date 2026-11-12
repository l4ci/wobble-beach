import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgVisitStore } from '../src/pg-visit-store';
import { visitStoreContract } from './visit-store-contract';

let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE visits, visit_events, visit_daily');
const num = (v: string | number | null) => v === null ? null : Number(v);
const read = async () => ({
  visits: (await pool.query('SELECT id, started_at, last_seen_at, referrer_host, landing_path FROM visits ORDER BY id')).rows.map(r => ({ id: r.id, startedAt: num(r.started_at)!, lastSeenAt: num(r.last_seen_at)!, referrerHost: r.referrer_host, landingPath: r.landing_path })),
  events: (await pool.query('SELECT visit_id, seq, at, kind, mode FROM visit_events ORDER BY visit_id, seq')).rows.map(r => ({ visitId: r.visit_id, seq: r.seq, at: num(r.at)!, kind: r.kind, mode: r.mode })),
});
visitStoreContract('postgres', async () => { await clean(); return { store: pgVisitStore(pool), read }; });

describe('948 postgres visit store specifics', () => {
  const NOW = Date.UTC(2026, 10, 4, 12), D3 = Date.UTC(2026, 10, 3), old = NOW - 100 * 86_400_000;
  /** A pool whose clients throw on a statement that matches `fail`, to make one day's roll-up fail. */
  const failing = (fail: RegExp): pg.Pool => ({
    connect: async () => { const c = await pool.connect(); return { query: (sql: string, ...rest: unknown[]) => fail.test(sql) ? Promise.reject(new Error('boom')) : (c.query as (...a: unknown[]) => Promise<unknown>)(sql, ...rest), release: () => c.release() }; },
  }) as unknown as pg.Pool;
  const seed = (id: string, at: number) => pool.query('INSERT INTO visits(id, started_at, last_seen_at) VALUES($1, $2, $2)', [id, at]);

  it('a failed roll-up keeps the raw rows of that day, also past 90 days, and rolls up the other days', async () => {
    await clean();
    await seed('old', old); await seed('recent', D3);
    const store = pgVisitStore(failing(/INSERT INTO visit_daily/));
    await store.rollUp(NOW).catch(() => undefined);
    expect((await pool.query('SELECT id FROM visits ORDER BY id')).rows.map(r => r.id)).toEqual(['old', 'recent']);
    expect((await pool.query('SELECT count(*)::int AS n FROM visit_daily')).rows[0].n).toBe(0);
    expect(await pgVisitStore(pool).rollUp(NOW)).toMatchObject({ deleted: 1 }); // the healthy run catches up and then deletes
    expect((await pool.query('SELECT id FROM visits')).rows.map(r => r.id)).toEqual(['recent']);
  });
  it('writes one statement per table for a flush', async () => {
    await clean();
    const sql: string[] = [];
    const spy = { connect: async () => { const c = await pool.connect(); return { query: (s: string, ...r: unknown[]) => { sql.push(s); return (c.query as (...a: unknown[]) => Promise<unknown>)(s, ...r); }, release: () => c.release() }; } } as unknown as pg.Pool;
    await pgVisitStore(spy).persist({
      visits: Array.from({ length: 20 }, (_, i) => ({ id: `v${i}`, startedAt: D3, referrerHost: null, landingPath: '/' })),
      seen: Array.from({ length: 20 }, (_, i) => ({ id: `v${i}`, at: D3 + 1 })),
      events: Array.from({ length: 20 }, (_, i) => ({ visitId: `v${i}`, seq: 1, at: D3, kind: 'registered' as const, mode: null })),
    });
    expect(sql.filter(s => /INSERT INTO visits/.test(s))).toHaveLength(1);
    expect(sql.filter(s => /UPDATE visits/.test(s))).toHaveLength(1);
    expect(sql.filter(s => /INSERT INTO visit_events/.test(s))).toHaveLength(1);
  });
  it('rejects a kind or mode outside the closed lists', async () => {
    await clean();
    await seed('a', D3);
    await expect(pgVisitStore(pool).persist({ visits: [], seen: [], events: [{ visitId: 'a', seq: 1, at: D3, kind: 'x' as 'registered', mode: null }] })).rejects.toThrow();
    await expect(pgVisitStore(pool).persist({ visits: [], seen: [], events: [{ visitId: 'a', seq: 1, at: D3, kind: 'match-start', mode: 'x' as 'solo' }] })).rejects.toThrow();
    expect((await pool.query('SELECT count(*)::int AS n FROM visit_events')).rows[0].n).toBe(0);
  });
  it('013 and 014 are additive and rerun without effect', async () => {
    expect(await migrate(pool)).toEqual([]);
    for (const t of ['visits', 'visit_events', 'visit_daily']) expect((await pool.query('SELECT to_regclass($1) AS r', [t])).rows[0].r).toBe(t);
  });
});
