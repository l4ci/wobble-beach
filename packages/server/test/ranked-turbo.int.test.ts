import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { holdSettled } from '../src/pg-rating';
import { pgStore } from '../src/pg-store';
import { pgAuthStore } from '../src/pg-auth-store';
import { accountHarness } from './account-saves-contract';
import { rankedTurboContract } from './ranked-turbo-contract';

// The ranked modes contract (#2926) on PostgreSQL: `ratings` stays Classic, `turbo_ratings` and `rating_changes.mode` hold Turbo.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });
const clean = () => pool.query('TRUNCATE accounts,devices,account_login_grants,pending_account_deletions,revoked_device_tokens,ledger_entries,ledger_balances,ratings,board_entries CASCADE');

rankedTurboContract('postgres', async () => { await clean(); return accountHarness(pgStore(pool), pgAuthStore(pool)); }, {
  async rating(_f, accountId, mode, rating, games, at) {
    await pool.query(`INSERT INTO ${mode === 'turbo' ? 'turbo_ratings' : 'ratings'}(account_id,rating,games,updated_at) VALUES($1,$2,$3,$4) ON CONFLICT (account_id) DO UPDATE SET rating=excluded.rating,games=excluded.games,updated_at=excluded.updated_at`, [accountId, rating, games, at]);
  },
  hold: (_f, t, at) => holdSettled(pool, t, at),
  async publicIdOf(_f, accountId) { return (await pool.query<{ public_id: string }>('SELECT public_id FROM board_entries WHERE account_id=$1', [accountId])).rows[0]!.public_id; },
});

describe('2926 the rollback query of docs/deploy.md', () => {
  const HOUR = 3_600_000;
  /** The one SQL block of the document that reads the mode of a ticket. */
  async function documented(): Promise<string> {
    const doc = await readFile(new URL('../../../docs/deploy.md', import.meta.url), 'utf8');
    const blocks = [...doc.matchAll(/```sql\n([\s\S]*?)```/g)].map(m => m[1]!).filter(sql => sql.includes("rules->>'turbo'"));
    expect(blocks).toHaveLength(1);
    return blocks[0]!;
  }
  const read = async () => (await pool.query<Record<string, string>>(await documented())).rows.map(r => Object.values(r).map(Number));

  it('counts the Turbo tickets that can still be settled and, apart from them, the parked ones; never an expired one without evidence', async () => {
    await clean();
    const seats = await Promise.all(['a', 'b'].map(async n => (await pool.query<{ id: string }>('INSERT INTO accounts(email) VALUES($1) RETURNING id', [`${n}@example.com`])).rows[0]!.id));
    const now = Date.now();
    const add = (id: string, turbo: boolean, expiresAt: number, evidenceAt: number | null, extra: { status?: string; parkedAt?: number } = {}) => pool.query(
      `INSERT INTO match_tickets(id,account_id,opponent_account_id,mode,rules,seed,initial_frame,version,issued_at,expires_at,declared_loadout,declared_quest_period,opponent_declared_loadout,opponent_declared_quest_period,ranked,status,evidence_at,settlement_parked_at)
       VALUES($1,$2,$3,'online',$4,1,0,'v',$5,$6,'{}','{}','{}','{}',true,$7,$8,$9)`,
      [id, ...seats, JSON.stringify({ turbo }), now - 25 * HOUR, expiresAt, extra.status ?? 'open', evidenceAt, extra.parkedAt ?? null]);
    await add('expired-without-evidence', true, now - HOUR, null);
    await add('classic', false, now + HOUR, now);
    await add('settled', true, now + HOUR, now, { status: 'settled' });
    expect(await read(), 'nothing left to wait for').toEqual([[0, 0]]);
    await add('not-started', true, now + HOUR, null);
    await add('expired-with-evidence', true, now - 1000, now - 2000);
    await add('parked', true, now - HOUR, now - 2 * HOUR, { parkedAt: now - HOUR });
    expect(await read()).toEqual([[2, 1]]);
  });
});
