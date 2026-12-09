import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { DEFAULT_POOL_CONFIG } from '../src/config';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { ledgerContract } from './ledger-contract';
import { careerContract } from './career-contract';

// The shadow ledger contract (#1343) on PostgreSQL: bookings in the ticket's transaction, once per (ticket, account, profile).
let pool: pg.Pool, quick: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); quick = createPool(process.env.DATABASE_URL, undefined, { ...DEFAULT_POOL_CONFIG, statementTimeoutMs: 1_500 }); });
afterAll(async () => { await quick.end(); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,economy_epochs CASCADE');

// A device row held FOR SHARE parks a request of its account after the account row lock (account, then device).
const holdDevice = async (device: string) => {
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT id FROM devices WHERE id=$1 FOR SHARE', [device]);
  return async () => { try { await c.query('ROLLBACK'); } finally { c.release(); } };
};

// A pool whose statements time out after 1.5 s: a held balance row turns the booking's wait into SQLSTATE 57014 (#1364).
const holdBalance = async (accountId: string, profileId: string) => {
  await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,1) ON CONFLICT DO NOTHING', [accountId, profileId]);
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId]);
  return async () => { try { await c.query('ROLLBACK'); } finally { c.release(); } };
};

ledgerContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, holdDevice,
  { make: async () => { await clean(); return accountHarness(pgStore(quick), pgAuthStore(quick)); }, holdBalance });

// The career contract (#1725) on PostgreSQL: the store reads the switch object on every closing, the epoch from economy_epochs.
careerContract('postgres', async (economy, epoch = true) => {
  await clean(); await pool.query('TRUNCATE economy_epochs CASCADE');
  const store = pgStore(pool, {}, economy);
  if (epoch) await store.cutover.open(50);
  return accountHarness(store, pgAuthStore(pool));
});
