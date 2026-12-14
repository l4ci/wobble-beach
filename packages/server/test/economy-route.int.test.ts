import type pg from 'pg';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { buildApp } from '../src/app';
import { testApp } from './test-app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { authDeps } from './match-http';
import { economyRouteContract } from './economy-route-contract';
import { heldAccount } from './economy-rig';

// The economy read route (#1346 T3) on PostgreSQL: the reply is derived from the profile's ledger rows.
let pool: pg.Pool;
const apps: Awaited<ReturnType<typeof buildApp>>[] = [];
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterEach(async () => { await Promise.all(apps.splice(0).map(a => a.close())); });
// An open epoch must not outlive this file: the suites after it share the schema and would book `preopen`.
afterAll(async () => { await clean(); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,economy_openings,economy_epochs CASCADE');
let n = 0;

economyRouteContract('postgres', async ({ economyLive, epoch = economyLive }) => {
  await clean();
  const store = pgStore(pool, {}, { economyLive }), auth = authDeps(pgAuthStore(pool));
  if (epoch) await store.cutover.open(Date.now());
  const app = await testApp({ store, ...auth.deps, matches: { enabled: true, sweepMs: 0 } });
  apps.push(app);
  return {
    app,
    async open() { await store.cutover.open(Date.now()); },
    account: (name, ...ids) => heldAccount(app, store, auth.token, name, ids, Date.now()),
    async book(accountId, profileId, rows) {
      for (const r of rows) {
        await pool.query('INSERT INTO ledger_entries(account_id,profile_id,ticket_id,request_id,item_id,source,gold,xp,economy_version,booked_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,0,1)',
          [accountId, profileId, r.source === 'purchase' ? null : `t${++n}`, r.source === 'purchase' ? `r${++n}` : null, r.itemId ?? null, r.source, r.gold, r.xp]);
      }
    },
  };
});
