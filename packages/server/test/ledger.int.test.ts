import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { ledgerContract } from './ledger-contract';

// The shadow ledger contract (#1343) on PostgreSQL: bookings in the ticket's transaction, once per (ticket, account, profile).
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances CASCADE');

// A device row held FOR SHARE parks a request of its account after the account row lock (account, then device).
const holdDevice = async (device: string) => {
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT id FROM devices WHERE id=$1 FOR SHARE', [device]);
  return async () => { try { await c.query('ROLLBACK'); } finally { c.release(); } };
};

ledgerContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, holdDevice);
