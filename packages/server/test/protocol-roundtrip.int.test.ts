import type pg from 'pg';
import { afterAll, beforeAll } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgAuthStore } from '../src/pg-auth-store';
import { pgStore } from '../src/pg-store';
import { protocolRoundtrip } from './protocol-roundtrip-contract';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required for the integration suite (pnpm test:int)');

let pool: pg.Pool;
beforeAll(async () => { pool = createPool(url); await migrate(pool); });
afterAll(async () => { await pool.end(); });

// The same client-service round trips as protocol-roundtrip.test.ts, on the PostgreSQL stores.
protocolRoundtrip(async () => {
  await pool.query('TRUNCATE accounts, devices, account_login_grants, pending_account_deletions, revoked_device_tokens CASCADE');
  return {
    store: pgStore(pool), authStore: pgAuthStore(pool),
    seedRating: async (id, rating, games) => {
      await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at', [id, rating, games, Date.now()]);
    },
  };
});
