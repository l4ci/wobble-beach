import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgStore } from '../src/pg-store';
import { accountHarness } from './account-saves-contract';
import { offlineBudgetContract } from './offline-budget-contract';

// The time budget of a profile's offline matches (#3168) on PostgreSQL.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(() => pool.end());
offlineBudgetContract('postgres', async () => { await pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,economy_epochs CASCADE'); return accountHarness(pgStore(pool), pgAuthStore(pool)); });
