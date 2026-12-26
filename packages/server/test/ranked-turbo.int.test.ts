import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { holdSettled } from '../src/pg-rating';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { rankedTurboContract } from './ranked-turbo-contract';

// The ranked modes contract (#2926) on PostgreSQL: `ratings` stays Classic, `turbo_ratings` and `rating_changes.mode` hold Turbo.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,board_entries CASCADE');

rankedTurboContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  async rating(_f, accountId, mode, rating, games, at) {
    await pool.query(`INSERT INTO ${mode === 'turbo' ? 'turbo_ratings' : 'ratings'}(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at`, [accountId, rating, games, at]);
  },
  hold: (_f, t, at) => holdSettled(pool, t, at),
  async publicIdOf(_f, accountId) { return (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]!.public_id; },
});
