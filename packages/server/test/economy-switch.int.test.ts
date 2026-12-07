import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { economySwitchContract } from './economy-switch-contract';

let pool: pg.Pool;
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,match_tickets,referral_codes,referrals,economy_openings,economy_epochs CASCADE');
beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  pool = createPool(process.env.DATABASE_URL);
  await migrate(pool);
});
afterAll(async () => { await clean(); await pool.end(); });

economySwitchContract('postgres', async config => {
  await clean();
  return { store: pgStore(pool, {}, config), auth: pgAuthStore(pool) };
});

it('2100 rejects the old PostgreSQL store-side economy switch', () => {
  const stale = { beforeCommit: async () => {}, economyLive: true };
  expect(() => pgStore(pool, stale)).toThrow(/economyLive/);
});
