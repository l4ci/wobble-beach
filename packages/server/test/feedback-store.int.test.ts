import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { FEEDBACK_LIMITS } from '../src/feedback-store';
import { pgFeedbackStore } from '../src/pg-feedback-store';
import { feedbackStoreContract, messageId, note, replayOf, report, TECH } from './feedback-store-contract';

type Values = [kind: string, rating: number | null, body: string, tech: object | null, replay: object | null];
let pool: pg.Pool;
const accounts: string[] = [], NOW = Date.UTC(2026, 11, 30);
const account = async (): Promise<string> => { const id = (await pool.query<{ id: string }>("INSERT INTO accounts(email) VALUES('feedback-' || gen_random_uuid() || '@example.com') RETURNING id")).rows[0]!.id; accounts.push(id); return id; };
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.query('TRUNCATE feedback_messages'); await pool.query('DELETE FROM accounts WHERE id=ANY($1::uuid[])', [accounts]); await pool.end(); });

feedbackStoreContract('postgres', async limits => {
  await pool.query('TRUNCATE feedback_messages');
  const pair: [string, string] = [await account(), await account()];
  await pool.query("INSERT INTO board_entries(account_id,profile_id,name,country,chosen,hidden,updated_at) VALUES($1,'p','Ada','DE',true,true,1)", [pair[0]]);
  return { store: pgFeedbackStore(pool, { ...FEEDBACK_LIMITS, ...limits }), accounts: pair };
});
describe('3096 postgres feedback table', () => {
  it('holds only the stated columns, and refuses values outside them even when written directly', async () => {
    await pool.query('TRUNCATE feedback_messages');
    expect((await pool.query("SELECT column_name FROM information_schema.columns WHERE table_name='feedback_messages' AND table_schema=current_schema() ORDER BY ordinal_position")).rows.map(r => r.column_name))
      .toEqual(['id', 'kind', 'rating', 'body', 'account_id', 'tech', 'replay', 'replay_bytes', 'at']);
    const insert = (...values: Values) => pool.query('INSERT INTO feedback_messages(id,kind,rating,body,tech,replay,at) VALUES(gen_random_uuid(),$1,$2,$3,$4,$5,now())', [...values]);
    const refused: Values[] = [['praise', 1, '', null, null], ['feedback', 6, '', null, null], ['feedback', 1, 'x'.repeat(1001), null, null], ['feedback', 1, '', TECH, null], ['feedback', 1, '', null, {}], ['bug', 1, 'x', TECH, null], ['bug', null, 'x', null, null]];
    for (const bad of refused) await expect(insert(...bad), JSON.stringify(bad).slice(0, 60)).rejects.toThrow(/violates check constraint/);
    await insert('feedback', 1, '', null, null); await insert('bug', null, 'x', TECH, {});
  });
  it('keeps both limits when many messages arrive at once', async () => {
    await pool.query('TRUNCATE feedback_messages');
    const store = pgFeedbackStore(pool, { rows: 5, replayBytes: 250 });
    const taken = await Promise.all(Array.from({ length: 12 }, (_, i) => store.save(report(i + 1, { replay: replayOf(100) }), null, NOW + i)));
    expect(taken.filter(t => t !== 'full')).toHaveLength(5);
    const rows = await store.page('bug', null);
    expect([rows.length, rows.filter(r => r.replay === 'kept').length]).toEqual([5, 2]);
  });
  it('says so when the account is gone, and stores nothing', async () => {
    await pool.query('TRUNCATE feedback_messages');
    const store = pgFeedbackStore(pool);
    expect(await store.save(note(1), messageId(77), NOW)).toBe('no-account');
    expect(await store.page('feedback', null)).toEqual([]);
  });
});
