import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { START_MARK_MARGIN_MS } from '../src/match-store';
import { setStartMarkSince } from './start-mark-since';
import { AT, achievementClaimContract, freeze, withDocs } from './achievement-claims-contract';
import { baselineOf } from '../src/achievement-progress';

// The achievement claim contract (#1409) on PostgreSQL: one transaction under the account row lock, then the balance row.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await setStartMarkSince(pool, Date.now()); await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances CASCADE');
const harness = async (startMarkSince = -START_MARK_MARGIN_MS) => { await clean(); await setStartMarkSince(pool, startMarkSince); return accountHarness(pgStore(pool), pgAuthStore(pool)); };

achievementClaimContract('postgres', harness);

it('1409 postgres: a claim row and its balance cascade with the account row', async () => {
  const f = await harness(), me = f.proof.accountId;
  await freeze(f, await withDocs(f, { stats: { games: 60 } }));
  expect(await f.store.achievements.claim(f.proof, f.device, { profileId: 'p1', id: 'games', tier: 1, requestId: 'r1', at: AT })).toMatchObject({ kind: 'ok' });
  await pool.query('DELETE FROM accounts WHERE id=$1', [me]);
  expect((await pool.query('SELECT count(*)::int AS n FROM ledger_entries WHERE account_id=$1', [me])).rows[0].n).toBe(0);
  expect((await pool.query('SELECT count(*)::int AS n FROM ledger_balances WHERE account_id=$1', [me])).rows[0].n).toBe(0);
});

it('1481 postgres: the progress row and its baseline cascade with the account row', async () => {
  const f = await harness(), me = f.proof.accountId;
  const docs = await withDocs(f, { stats: { games: 60 } });
  expect(await f.store.achievements.freezeBaseline(me, 'p1', baselineOf(docs, 'p1', AT))).toBe(true);
  expect((await pool.query('SELECT count(*)::int AS n FROM achievement_progress WHERE account_id=$1', [me])).rows[0].n).toBe(1);
  await pool.query('DELETE FROM accounts WHERE id=$1', [me]);
  expect((await pool.query('SELECT count(*)::int AS n FROM achievement_progress WHERE account_id=$1', [me])).rows[0].n).toBe(0);
});
