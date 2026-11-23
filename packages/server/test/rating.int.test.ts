import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { DEFAULT_POOL_CONFIG } from '../src/config';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { ratingContract } from './rating-contract';

// The rating contract (#1331) on PostgreSQL: both seats rated in the settling transaction, once per ticket, also under real
// concurrency (two seats committing, the sweep racing two status reads).
let pool: pg.Pool, quick: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); quick = createPool(process.env.DATABASE_URL, undefined, { ...DEFAULT_POOL_CONFIG, statementTimeoutMs: 1_500 }); });
afterAll(async () => { await quick.end(); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,account_endings,pair_endings CASCADE');

// A pool whose statements time out after 1.5 s: a held rating row turns the settlement's wait into SQLSTATE 57014.
const holdRating = async (accountId: string) => {
  await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1000,0,1) ON CONFLICT DO NOTHING', [accountId]);
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT 1 FROM ratings WHERE account_id=$1 FOR UPDATE', [accountId]);
  return async () => { try { await c.query('ROLLBACK'); } finally { c.release(); } };
};

const holdBalance = async (accountId: string, profileId: string) => {
  await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,0,0,0,0,1,1) ON CONFLICT DO NOTHING', [accountId, profileId]);
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT 1 FROM ledger_balances WHERE account_id=$1 AND profile_id=$2 FOR UPDATE', [accountId, profileId]);
  return async () => { try { await c.query('ROLLBACK'); } finally { c.release(); } };
};

// A game count at the integer ceiling: the next rated game cannot be written (22003), a persistent fault, not a lock conflict.
const poison = async (_f: unknown, accountId: string) => {
  await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,1000,2147483647,1) ON CONFLICT (account_id) DO UPDATE SET games=2147483647', [accountId]);
};
// A pool whose connections fail every rating insert of `cutAccount` with `cutFault()` (a lost connection, an unknown error class).
let cutAccount: string | null = null, cutFault: () => Error = () => new Error('Connection terminated unexpectedly');
const cutting = (p: pg.Pool): pg.Pool => new Proxy(p, { get(target, prop) {
  if (prop === 'connect') return async () => {
    const c = await target.connect();
    return new Proxy(c, { get(ct, cp) {
      if (cp === 'query') return (sql: unknown, params?: unknown[]) => (cutAccount && typeof sql === 'string' && sql.startsWith('INSERT INTO ratings') && params?.[0] === cutAccount
        ? Promise.reject(cutFault()) : ct.query(sql as string, params));
      const v: unknown = Reflect.get(ct, cp);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(ct) : v;
    } });
  };
  const v: unknown = Reflect.get(target, prop);
  return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v;
} });
const cut = { make: async () => { await clean(); cutAccount = null; const p = cutting(pool); return accountHarness(pgStore(p), pgAuthStore(p)); },
  cut: async (_f: unknown, accountId: string, fault: () => Error) => { cutAccount = accountId; cutFault = fault; } };
ratingContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, poison, cut,
  { make: async () => { await clean(); return accountHarness(pgStore(quick), pgAuthStore(quick)); }, holdRating, holdBalance });
