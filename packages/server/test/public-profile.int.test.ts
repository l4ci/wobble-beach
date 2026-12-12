import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { publicProfileContract } from './public-profile-contract';

// The public profile contract (#2325) on PostgreSQL: the one-statement read by public id and the column default of migration 049.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,board_entries CASCADE');

publicProfileContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  async rating(f, accountId, rating, games) {
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at', [accountId, rating, games, f.proof.now()]);
  },
  async xp(f, accountId, profileId, xp) {
    await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,$3,0,0,1,$4)', [accountId, profileId, xp, f.proof.now()]);
  },
  async publicIdOf(_f, accountId) {
    return (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]?.public_id ?? null;
  },
});
