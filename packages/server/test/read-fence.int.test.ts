import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { readFenceContract } from './read-fence-contract';
import { NOW } from './admin-store-contract';

// The read-side deletion fence (#1665) on PostgreSQL: the fragments of pg-read-fence.ts in every admin and leaderboard read.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });

readFenceContract('postgres', async () => {
  await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ratings,board_entries CASCADE');
  return { store: pgStore(pool), auth: pgAuthStore(pool), setTime: () => {},
    stamp: async (device, at) => { await pool.query('UPDATE devices SET created_at=$2 WHERE id=$1', [device, new Date(at)]); },
    seed: async (accountId, rating, games) => { await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4)', [accountId, rating, games, NOW]); } };
});
