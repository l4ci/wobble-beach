import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { endingCountContract } from './ending-counts-contract';
import { V, declared, input, limits, ok, opponent, ticket, withProfile } from './ledger-contract';

// The ending count contract (#1339) on PostgreSQL: counted in the settling transaction, once per ticket.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,account_endings,pair_endings CASCADE');
const make = async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); };
endingCountContract('postgres', make);

it('1339 AC-1 keeps one row per account and one per pair however many tickets close; the rows go with a deleted account', async () => {
  const f = await make(), m = f.store.matches;
  await withProfile(f, f.proof, f.device, 'p1');
  const b = await opponent(f, 'guest-b', 'p2');
  for (let k = 0; k < 12; k++) {
    const id = `bd${k}`;
    await m.issue(f.proof, f.device, ticket(id, 'online', 'p1'), limits);
    await m.join(b.proof, b.device, id, { now: 200, version: V, serverVersion: V, profileId: 'p2', declared });
    await m.commit(f.proof, f.device, id, input(1, ok(id, 'online')));
    await m.commit(b.proof, b.device, id, input(1, ok(id, 'online')));
  }
  const rows = async () => (await pool.query<{ a: number; p: number }>('SELECT (SELECT count(*)::int FROM account_endings) AS a, (SELECT count(*)::int FROM pair_endings) AS p')).rows[0];
  expect(await rows()).toEqual({ a: 2, p: 1 });
  expect(await f.store.endings.pair(f.proof.accountId, b.proof.accountId)).toMatchObject({ endings: 12 });
  await pool.query('DELETE FROM accounts WHERE id=$1', [b.proof.accountId]);
  expect(await rows()).toEqual({ a: 1, p: 0 });
});
