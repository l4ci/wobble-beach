import { describe, expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { bookSettled } from '../src/pg-ledger';
import type { StoredTicket } from '../src/match-store';

// `bookSettled` decides what a failed booking does to the settlement around it (#1343). A lock conflict must fail the whole
// transaction (the ticket stays open and settles with its booking on the next try); any other fault is reported and swallowed.
const ticket = { id: 't1', accountId: 'a', profileId: 'p1', opponentAccountId: null, opponentProfileId: null, version: CANONICAL_VERSION } as unknown as StoredTicket;
const result = {} as VerifiedResult;
const balanceRow = { account_id: 'a', profile_id: 'p1', gold: '0', xp: '0', gold_earned: '0', reward_streak: '0', reward_level: 1 };
/** A client whose statement starting with `at` throws `error`; `fresh`: the balance row insert creates the row. */
const failing = (error: unknown, at = 'SELECT EXISTS', fresh = false) => {
  const seen: string[] = [];
  const client = { query: async (sql: string) => {
    seen.push(sql.trim());
    if (sql.trim().startsWith(at)) throw error;
    if (sql.startsWith('INSERT INTO ledger_balances')) return { rows: [], rowCount: fresh ? 1 : 0 };
    if (sql.startsWith('SELECT * FROM ledger_balances')) return { rows: [balanceRow], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  } };
  return { client: client as never, seen };
};

describe('1343 bookSettled faults', () => {
  it.each([['deadlock', '40P01'], ['serialization failure', '40001'], ['lock not available', '55P03'], ['statement timeout', '57014']])('rethrows a %s after rolling its savepoint back', async (_, code) => {
    const { client, seen } = failing(Object.assign(new Error('conflict'), { code })), reported: unknown[] = [];
    await expect(bookSettled(client, ticket, result, 1, null, null, false, e => reported.push(e))).rejects.toMatchObject({ code });
    expect(seen).toContain('ROLLBACK TO SAVEPOINT ledger_booking');
    expect(reported).toEqual([]);
  });

  it('reports and swallows any other fault, so the ticket still settles', async () => {
    const { client } = failing(Object.assign(new Error('bad'), { code: '23514' })), reported: unknown[] = [];
    await expect(bookSettled(client, ticket, result, 1, null, null, false, e => reported.push(e))).resolves.toBeUndefined();
    expect(reported).toHaveLength(1);
  });
});

// #2359: the balance rows are locked before the savepoint, so a rolled-back booking still holds them and the later effects take
// them again in the global lock order. A row the booking created only to lock it is dropped after the rollback, as before.
describe('2359 balance locks outlive a rolled-back booking', () => {
  it('locks the balance rows before the savepoint and drops a fresh row after a fault', async () => {
    const { client, seen } = failing(Object.assign(new Error('bad'), { code: '23514' }), 'SELECT EXISTS', true);
    await bookSettled(client, ticket, result, 1, null, null, false, () => undefined);
    const lock = seen.findIndex(q => q.startsWith('SELECT * FROM ledger_balances')), savepoint = seen.indexOf('SAVEPOINT ledger_booking');
    const rollback = seen.indexOf('ROLLBACK TO SAVEPOINT ledger_booking'), drop = seen.findIndex(q => q.startsWith('DELETE FROM ledger_balances'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(lock).toBeLessThan(savepoint);
    expect(drop).toBeGreaterThan(rollback);
  });

  it('keeps an existing balance row after a fault', async () => {
    const { client, seen } = failing(Object.assign(new Error('bad'), { code: '23514' }));
    await bookSettled(client, ticket, result, 1, null, null, false, () => undefined);
    expect(seen.filter(q => q.startsWith('DELETE FROM ledger_balances'))).toEqual([]);
  });

  it('fails the settlement on a fault while taking the balance locks, before any savepoint', async () => {
    const { client, seen } = failing(Object.assign(new Error('bad'), { code: '23503' }), 'INSERT INTO ledger_balances'), reported: unknown[] = [];
    await expect(bookSettled(client, ticket, result, 1, null, null, false, e => reported.push(e))).rejects.toMatchObject({ code: '23503' });
    expect(seen).not.toContain('SAVEPOINT ledger_booking');
    expect(reported).toEqual([]);
  });
});
