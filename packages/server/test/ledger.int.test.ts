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

ledgerContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); });
