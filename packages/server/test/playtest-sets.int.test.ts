import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgPlaytestSetStore, playtestSetMatches } from '../src/pg-playtest-sets';
import { pgPlaytestStore } from '../src/pg-playtest-store';
import { vote, voteId } from './playtest-store-contract';
import { OTHER, playtestSetContract, STANDARD } from './playtest-set-contract';
import { throwawaySchemas } from './throwaway-schema';

const REAL = fileURLToPath(new URL('../migrations/', import.meta.url)), NOW = Date.UTC(2026, 11, 28);
const schemas = throwawaySchemas();
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.query('TRUNCATE playtest_sets CASCADE'); await pool.query("DELETE FROM accounts WHERE email LIKE 'playtest-set-%'"); await pool.end(); });
const account = async (db: pg.Pool = pool) => (await db.query<{ id: string }>("INSERT INTO accounts(id,email) VALUES(gen_random_uuid(),'playtest-set-' || gen_random_uuid() || '@example.com') RETURNING id")).rows[0]!.id;
playtestSetContract('postgres', async () => { await pool.query('TRUNCATE playtest_sets CASCADE'); return pgPlaytestSetStore(pool, STANDARD); }, account);

describe('3065 the playtest sets in the database', () => {
  it('names the admin, and keeps the line without a name when the account is deleted', async () => {
    await pool.query('TRUNCATE playtest_sets CASCADE');
    const store = pgPlaytestSetStore(pool, STANDARD), who = await account();
    await pool.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at) VALUES($1,'p','Ada','DE',true,false,2)", [who]);
    await store.save(OTHER, 1, who, NOW);
    expect(await store.log()).toEqual([{ set: 2, numbers: OTHER, at: NOW, accountId: who, name: 'Ada' }]);
    await pool.query('DELETE FROM accounts WHERE id=$1', [who]);
    expect(await store.log()).toEqual([{ set: 2, numbers: OTHER, at: NOW, accountId: null, name: null }]);
  });
  it('counts the finished matches of each set, and those of version 1 on their own', async () => {
    await pool.query('TRUNCATE playtest_sets CASCADE');
    const store = pgPlaytestSetStore(pool, STANDARD), who = await account();
    await store.save(OTHER, 1, who, NOW);
    const before = (await playtestSetMatches(pool)).find(m => m.set === null) ?? { bot: 0, online: 0 };
    const ticket = (mode: string, moves: unknown, status = 'settled', more: object = {}) => pool.query(`INSERT INTO match_tickets(id,account_id,declared_loadout,declared_quest_period,mode,rules,seed,version,status,issued_at,expires_at,closed_at)
      VALUES('playtest-set-' || gen_random_uuid(),$1,'{}','{}',$2,$3,1,'v',$4,1,60001,$5)`, [who, mode, JSON.stringify({ moves, ...more }), status, status === 'open' ? null : 2]);
    try {
      await ticket('bot', 1); await ticket('bot', OTHER); await ticket('bot', OTHER); await ticket('online', OTHER); await ticket('bot', OTHER, 'open'); await ticket('online', STANDARD);
      await ticket('bot', STANDARD, 'settled', { team: { v: 1, bots: [false, true, true, true], own: 0 } });   // two against two is no playtest (#3327)
      expect(await playtestSetMatches(pool)).toEqual([{ set: 2, bot: 2, online: 1 }, { set: 1, bot: 0, online: 1 }, { set: null, bot: before.bot + 1, online: before.online }]);
    } finally { await pool.query('DELETE FROM match_tickets WHERE account_id=$1', [who]); }
  });
  it('migrates a filled table without a change to any vote, and an API from before the sets still writes right data', async () => {
    const db = await schemas.fresh(), dir = await mkdtemp(join(tmpdir(), 'wobble-sets-'));
    try {
      for (const f of (await readdir(REAL)).filter(f => f.endsWith('.sql') && f < '059')) await copyFile(REAL + f, join(dir, f));
      await migrate(db, `${dir}/`);
      await db.query("INSERT INTO playtest_votes SELECT gen_random_uuid(),'touch','bot','up',NULL,'down','text ' || n,to_timestamp(1766000000 + n) FROM generate_series(1,5000) n");
      const rows = async () => (await db.query('SELECT * FROM playtest_votes ORDER BY at')).rows, before = await rows();
      expect(await migrate(db)).toEqual(expect.arrayContaining(['059_playtest_sets.sql']));
      expect(await rows()).toEqual(before);
      // The statements of the API before the sets (0.38.0), word for word.
      const row = [voteId(1), 'touch', 'bot', 'up', null, null, 'old API', new Date(NOW)];
      const change = 'device=$2,mode=$3,crouch=$4,spike=$5,dive=$6,comment=$7,at=$8';
      expect((await db.query(`UPDATE playtest_votes SET ${change} WHERE id=$1`, row)).rowCount).toBe(0);
      await db.query(`INSERT INTO playtest_votes(id,device,mode,crouch,spike,dive,comment,at) SELECT $1::uuid,$2,$3,$4,$5,$6,$7,$8::timestamptz WHERE (SELECT count(*) FROM playtest_votes) < $9
        ON CONFLICT(id) DO UPDATE SET device=EXCLUDED.device`, [...row, 50_000]);
      await pgPlaytestSetStore(db, STANDARD).active();
      const store = pgPlaytestStore(db);
      await store.save(vote(1, { set: 1, comment: 'new API' }), NOW + 1);
      const all = await store.all();
      expect(all).toHaveLength(5002);
      expect(all.slice(0, 2).map(r => [r.set, r.comment, r.old])).toEqual([[1, 'new API', undefined], [undefined, 'old API', true]]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
