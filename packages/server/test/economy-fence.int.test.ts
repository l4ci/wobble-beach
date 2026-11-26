import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll } from 'vitest';
import type pg from 'pg';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { economyFenceContract } from './economy-fence-contract';

// A throwaway schema (see accounts.int.test.ts): search_path holds only it, so migrate() and the stores see nothing else.
const schema = 'wobble_fence_' + randomBytes(6).toString('hex');
let admin: pg.Pool, pool: pg.Pool;
beforeAll(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required');
  admin = createPool(process.env.DATABASE_URL); await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(process.env.DATABASE_URL); url.searchParams.set('options', `-c search_path=${schema}`);
  pool = createPool(url.toString()); await migrate(pool);
});
afterAll(async () => { await pool?.end(); await admin?.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin?.end(); });

economyFenceContract('PostgreSQL', async () => {
  await pool.query('TRUNCATE accounts, devices, account_login_grants, economy_epochs CASCADE');
  return { store: pgStore(pool), auth: pgAuthStore(pool),
    async fund(accountId, profileId, entries, b) {
      for (const e of entries) await pool.query('INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [accountId, profileId, e.ticketId, e.requestId ?? null, e.itemId ?? null, e.source, e.gold, e.xp, e.economyVersion, e.bookedAt]);
      await pool.query('INSERT INTO ledger_balances(account_id,profile_id,gold,xp,gold_earned,reward_streak,reward_level,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,0)',
        [accountId, profileId, b.gold, b.xp, b.goldEarned, b.rewardStreak, b.rewardLevel]);
    } };
});
