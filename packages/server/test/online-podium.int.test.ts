import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgStore } from '../src/pg-store';
import { accountHarness } from './account-saves-contract';
import { onlinePodiumContract } from './online-podium-contract';

// The gold for first place (#2892) on PostgreSQL: one transaction under the account row, so an account's bookings of a day follow each other.
let pool: pg.Pool;
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,economy_epochs CASCADE');
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await clean(); await pool.end(); });

onlinePodiumContract('postgres', async ({ live = true, openedAt = 50 } = {}) => {
  await clean();
  const store = pgStore(pool, {}, { economyLive: live });
  await store.cutover.open(openedAt);
  return accountHarness(store, pgAuthStore(pool));
}, async (_f, proof) => { await pool.query("INSERT INTO pending_account_deletions(account_id,device_hashes) VALUES($1,'{}')", [proof.accountId]); });
