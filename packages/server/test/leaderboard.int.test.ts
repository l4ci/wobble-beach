import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { leaderboardContract } from './leaderboard-contract';

// The leaderboard contract (#1333) on PostgreSQL: the one-statement board query against real ratings and board entries.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,board_entries CASCADE');

leaderboardContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); },
  async (f, accountId, rating, games, at = f.proof.now()) => {
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at', [accountId, rating, games, at]);
  },
  async (_f, accountId, at) => {
    await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)', [`held-${accountId}`, accountId, at]);
  });
