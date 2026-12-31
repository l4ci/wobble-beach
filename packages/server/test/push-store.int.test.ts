import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgPushStore } from '../src/pg-push-store';
import { pushStoreContract } from './push-store-contract';

let pool: pg.Pool;
const accounts: string[] = [];
const account = async (): Promise<string> => { const id = (await pool.query<{ id: string }>("INSERT INTO accounts(email) VALUES('push-' || gen_random_uuid() || '@example.com') RETURNING id")).rows[0]!.id; accounts.push(id); return id; };
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.query('DELETE FROM accounts WHERE id=ANY($1::uuid[])', [accounts]); await pool.end(); });

pushStoreContract('postgres', async () => {
  await pool.query('DELETE FROM push_subscriptions');
  return { store: pgPushStore(pool), accounts: [await account(), await account()] };
});

describe('3210 postgres push table', () => {
  it('loses the rows with the account, and says so for a save after that', async () => {
    const store = pgPushStore(pool), id = await account();
    const write = { endpoint: 'https://fcm.googleapis.com/fcm/send/gone', p256dh: 'k', auth: 'a', lang: 'en', timeZone: 'UTC' };
    await store.save(id, 's', write, 1);
    await pool.query('DELETE FROM accounts WHERE id=$1', [id]);
    expect((await pool.query('SELECT 1 FROM push_subscriptions WHERE endpoint=$1', [write.endpoint])).rowCount).toBe(0);
    expect(await store.save(id, 's', write, 2)).toBe('no-account');
  });
  it('reads a switch that a stored row does not name as on', async () => {
    const store = pgPushStore(pool), id = await account();
    await store.save(id, 's', { endpoint: 'https://fcm.googleapis.com/fcm/send/old', p256dh: 'k', auth: 'a', lang: 'en', timeZone: 'UTC' }, 1);
    await pool.query(`UPDATE push_subscriptions SET types='{"friend":false}' WHERE account_id=$1`, [id]);
    expect((await store.list(id))[0]!.settings.types).toEqual({ invite: true, ready: true, friend: false, tournament: true, quests: false, season: false, news: false, playtest: false });
  });
});
