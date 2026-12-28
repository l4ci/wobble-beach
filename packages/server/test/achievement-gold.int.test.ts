import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { lockBalances, pgPostEntries } from '../src/pg-ledger';
import { pgStore } from '../src/pg-store';
import { accountHarness } from './account-saves-contract';
import { achievementGoldContract } from './achievement-gold-contract';

// The contract of #2937 on PostgreSQL: the account row lock makes a tier pay once over all profiles and devices.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,economy_epochs CASCADE');
afterAll(async () => { await clean(); await pool.end(); });
achievementGoldContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool, {}, { economyLive: true }), pgAuthStore(pool)); }, async rows => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockBalances(client, rows.map(e => [e.accountId, e.profileId] as const), rows[0]!.bookedAt);
    await pgPostEntries(client, rows, rows[0]!.bookedAt, 'throw');
    await client.query('COMMIT');
  } finally { client.release(); }
});
