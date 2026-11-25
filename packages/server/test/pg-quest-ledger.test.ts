import { describe, expect, it } from 'vitest';
import type { VerifiedResult } from '@wobble/shared';
import { CANONICAL_VERSION } from '@wobble/shared/match';
import { creditQuests } from '../src/pg-quest-ledger';
import type { StoredTicket } from '../src/match-store';

// `creditQuests` decides what a failed quest credit does to the settlement around it (#1345), as `bookSettled` does for the
// booking: a lock conflict or a statement timeout fails the whole transaction (the ticket stays open and its retry credits
// once); any other fault is reported and swallowed.
const ticket = { id: 't1', accountId: 'a', profileId: 'p1', opponentAccountId: null, opponentProfileId: null, version: CANONICAL_VERSION } as unknown as StoredTicket;
const result = {} as VerifiedResult;
const failing = (error: unknown) => {
  const seen: string[] = [];
  const client = { query: async (sql: string) => { seen.push(sql); if (sql.startsWith('INSERT INTO ledger_balances')) throw error; return { rows: [], rowCount: 0 }; } };
  return { client: client as never, seen };
};

describe('1345 creditQuests faults', () => {
  it.each([['deadlock', '40P01'], ['serialization failure', '40001'], ['lock not available', '55P03'], ['statement timeout', '57014']])('rethrows a %s after rolling its savepoint back', async (_, code) => {
    const { client, seen } = failing(Object.assign(new Error('conflict'), { code })), reported: unknown[] = [];
    await expect(creditQuests(client, ticket, result, 1, false, e => reported.push(e))).rejects.toMatchObject({ code });
    expect(seen).toContain('ROLLBACK TO SAVEPOINT quest_credit');
    expect(reported).toEqual([]);
  });

  it('reports and swallows any other fault, so the ticket still settles', async () => {
    const { client } = failing(Object.assign(new Error('bad'), { code: '23514' })), reported: unknown[] = [];
    await expect(creditQuests(client, ticket, result, 1, false, e => reported.push(e))).resolves.toBeUndefined();
    expect(reported).toHaveLength(1);
  });
});
