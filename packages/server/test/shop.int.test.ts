import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { shopContract, type Held } from './shop-contract';

// The shop purchase contract (#1344) on PostgreSQL: one transaction under the account row lock, then the balance row.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances CASCADE');
let n = 0;

/** Funding books a level-gold entry, as a settled ticket would. */
const fund = async (accountId: string, profileId: string, gold: number, xp = 0): Promise<void> => {
  await pool.query("INSERT INTO ledger_entries(account_id,profile_id,ticket_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,'level',$4,$5,0,1)", [accountId, profileId, `fund-${++n}`, gold, xp]);
  await pool.query(`INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,$3,$4,0,0,1,1)
    ON CONFLICT (account_id,profile_id) DO UPDATE SET gold=ledger_balances.gold+EXCLUDED.gold, xp=ledger_balances.xp+EXCLUDED.xp`, [accountId, profileId, gold, xp]);
};

/** A booking in flight: holds the balance row, then books 100 gold and commits when released. `waiting` counts the backends blocked by it. */
const holdBalance = async (accountId: string, profileId: string): Promise<Held> => {
  const c = await pool.connect();
  await c.query('BEGIN');
  const { rows: [{ pid }] } = await c.query('SELECT pg_backend_pid() AS pid');
  await c.query('SELECT gold FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId]);
  return {
    release: async () => {
      try { await c.query('UPDATE ledger_balances SET gold=gold+100 WHERE account_id=$1 AND profile_id=$2', [accountId, profileId]); await c.query('COMMIT'); } finally { c.release(); }
    },
    waiting: async () => Number((await pool.query('SELECT count(*) AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))', [pid])).rows[0].n),
  };
};

shopContract('postgres', async () => { await clean(); return { f: await accountHarness(pgStore(pool), pgAuthStore(pool)), fund }; }, holdBalance);
