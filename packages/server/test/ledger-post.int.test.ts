import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool, migrate } from '../src/db';
import { pgLedgerStore } from '../src/pg-ledger';
import { lockBalances, pgPostEntries } from '../src/pg-quest-ledger';
import type { LedgerEntry } from '../src/ledger';
import { ledgerPostContract } from './ledger-post-contract';

// The posting step of a reward (#1821) on PostgreSQL: the unique keys (receipt, request id) under ON CONFLICT DO NOTHING.
let pool: pg.Pool;
beforeAll(async () => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); await migrate(pool); });
afterAll(async () => { await pool.end(); });

const account = async (): Promise<string> => {
  await pool.query('TRUNCATE accounts, ledger_entries, ledger_balances CASCADE');
  return (await pool.query<{ id: string }>("INSERT INTO accounts(email) VALUES('post@example.com') RETURNING id")).rows[0]!.id;
};
const post = async (rows: readonly LedgerEntry[], at: number, repeat: 'skip' | 'throw'): Promise<number> => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await lockBalances(client, [...new Set(rows.map(r => `${r.accountId}\u0000${r.profileId}`))].map(k => k.split('\u0000') as [string, string]), at);
    const n = await pgPostEntries(client, rows, at, repeat);
    await client.query('COMMIT');
    return n;
  } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
};

ledgerPostContract('postgres', async () => {
  const accountId = await account(), ledger = pgLedgerStore(pool);
  return {
    accountId,
    post: async (rows, at) => { await post(rows, at, 'skip'); },
    balance: profileId => ledger.balance(accountId, profileId),
    entries: () => ledger.entries(accountId),
  };
});

it('sets the balance row\'s updated_at to the booking time', async () => {
  const accountId = await account();
  await post([{ ticketId: 'career:o1', accountId, profileId: 'p1', source: 'career', gold: 25, xp: 0, economyVersion: 1, bookedAt: 5_000 }], 5_000, 'skip');
  expect((await pool.query<{ updated_at: string }>('SELECT updated_at FROM ledger_balances WHERE account_id=$1', [accountId])).rows).toEqual([{ updated_at: '5000' }]);
});

it('fails the transaction on a repeat when the source asks for the unique key as its fence, moving nothing', async () => {
  const accountId = await account(), row: LedgerEntry = { ticketId: 'quest:w1', requestId: 'r1', accountId, profileId: 'p1', source: 'quest', gold: 40, xp: 0, economyVersion: 1, bookedAt: 1 };
  expect(await post([row], 1, 'throw')).toBe(1);
  await expect(post([{ ...row, requestId: 'r2' }], 2, 'throw')).rejects.toMatchObject({ code: '23505' });
  expect(await pgLedgerStore(pool).balance(accountId, 'p1')).toMatchObject({ gold: 40, goldEarned: 40 });
});
