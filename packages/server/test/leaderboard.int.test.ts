import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ROUTES, type LeaderboardReply } from '@wobble/shared';
import type { AppDeps } from '../src/app';
import { createPool, migrate } from '../src/db';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { leaderboardContract } from './leaderboard-contract';
import { authDeps, login } from './match-http';
import { testApp } from './test-app';

// The leaderboard contract (#1333) on PostgreSQL: the one-statement board query against real ratings and board entries.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,board_entries CASCADE');

leaderboardContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); },
  async (f, accountId, rating, games, at = f.proof.now()) => {
    await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at', [accountId, rating, games, at]);
  },
  async (_f, accountId, at) => {
    await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,$3)', [`held-${accountId}`, accountId, at]);
  });

it('2936 a stored look that is none leaves its podium place without a look, not the board without an answer', async () => {
  await clean();
  const store = pgStore(pool), auth = authDeps(pgAuthStore(pool), () => 1_000_000), app = await testApp({ store, ...auth.deps } as AppDeps);
  try {
    for (const [i, name] of ['ann', 'ben'].entries()) {
      const { headers } = await login(app, store, auth.token, name);
      const id = (await app.inject({ method: 'GET', url: ROUTES.accountSession.path, headers })).json<{ accountId: string }>().accountId;
      const res = await app.inject({ method: 'PUT', url: ROUTES.boardEntryWrite.path, headers, payload: { profileId: `prof-${name}`, name, country: 'DE', chosen: false, look: { skin: 'bumps', parts: [], color: 'Orange', ball: 'ball:logo' } } });
      expect(res.statusCode).toBe(200);
      await pool.query('INSERT INTO ratings(account_id,rating,games,updated_at) VALUES($1,$2,12,1000000)', [id, 1500 - i]);
      await pool.query('INSERT INTO rating_changes(ticket_id,account_id,created_at) VALUES($1,$2,1000000)', [`held-${id}`, id]);
      if (name === 'ann') await pool.query(`UPDATE board_entries SET look='{"skin":5,"parts":"x"}' WHERE account_id=$1`, [id]);
    }
    const res = await app.inject({ method: 'GET', url: ROUTES.leaderboard.path });
    expect(res.statusCode).toBe(200);
    expect(res.json<LeaderboardReply>().top.map(r => [r.name, r.look ?? null])).toEqual([['ann', null], ['ben', { skin: 'bumps', parts: [], color: 'Orange' }]]);
  } finally { await app.close(); }
});
