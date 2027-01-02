import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgPlaytestStore, playtestMatches } from '../src/pg-playtest-store';
import { playtestStoreContract, vote, voteId } from './playtest-store-contract';
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const empty = async () => { await pool.query('TRUNCATE playtest_votes, playtest_sets CASCADE'); await pool.query(`INSERT INTO playtest_sets VALUES(1,'{"n":1}',now()),(2,'{"n":2}',now())`); };
playtestStoreContract('postgres', async maxRows => { await empty(); return pgPlaytestStore(pool, maxRows); });
describe('2982 postgres playtest table', () => {
  it('holds only the stated columns, and refuses values outside them even when written directly', async () => {
    expect((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='playtest_votes' ORDER BY ordinal_position")).rows.map(r => r.column_name))
      .toEqual(['id', 'device', 'mode', 'crouch', 'spike', 'dive', 'comment', 'at']);
    await pool.query('TRUNCATE playtest_votes');
    const insert = (device: string, mode: string, crouch: string, comment: string) => pool.query('INSERT INTO playtest_votes(id,device,mode,crouch,comment,at) VALUES($1,$2,$3,$4,$5,now())', [voteId(1), device, mode, crouch, comment]);
    await expect(insert('phone', 'bot', 'up', '')).rejects.toThrow();
    await expect(insert('touch', 'ranked', 'up', '')).rejects.toThrow();
    await expect(insert('touch', 'bot', 'maybe', '')).rejects.toThrow();
    await expect(insert('touch', 'bot', 'up', 'x'.repeat(301))).rejects.toThrow();
  });
  it('keeps the limit when many devices write at once, on one set or another', async () => {
    await empty();
    const store = pgPlaytestStore(pool, 3);
    const taken = await Promise.all(Array.from({ length: 12 }, (_, i) => store.save(vote(i + 1, i % 2 ? { set: 1 } : {}), Date.UTC(2026, 11, 27))));
    expect(taken.filter(Boolean)).toHaveLength(3);
    expect(await store.all()).toHaveLength(3);
  });
  it('counts the finished playtest matches by bot or online, and no other match', async () => {
    const account = (await pool.query<{ id: string }>("INSERT INTO accounts(id, email) VALUES(gen_random_uuid(), 'playtest-' || gen_random_uuid() || '@example.com') RETURNING id")).rows[0]!.id;
    const before = await playtestMatches(pool);
    const ticket = (mode: string, rules: string, status: string) => pool.query(`INSERT INTO match_tickets(id,account_id,declared_loadout,declared_quest_period,mode,rules,seed,version,status,issued_at,expires_at,closed_at)
      VALUES('playtest-' || gen_random_uuid(),$1,'{}','{}',$2,$3,1,'v',$4,1,60001,$5)`, [account, mode, rules, status, status === 'open' ? null : 2]);
    try {
      await ticket('bot', '{"moves":1}', 'settled'); await ticket('bot', '{"moves":1}', 'settled'); await ticket('bot', '{"moves":1}', 'open');
      await ticket('online', '{"moves":1}', 'settled'); await ticket('bot', '{}', 'settled');
      await ticket('bot', '{"moves":1,"team":{"v":1,"bots":[false,true,true,true],"own":0}}', 'settled');   // two against two carries the moves and is no playtest (#3327)
      expect(await playtestMatches(pool)).toEqual({ bot: before.bot + 2, online: before.online + 1 });
    } finally {
      await pool.query('DELETE FROM match_tickets WHERE account_id=$1', [account]); await pool.query('DELETE FROM accounts WHERE id=$1', [account]);
    }
  });
});
