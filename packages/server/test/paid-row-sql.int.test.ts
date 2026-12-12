import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPool } from '../src/db';
import { LEDGER_SOURCES, PAID_ROW_SQL, UNPAID_SOURCES, paidEntry, paidRowSql, type LedgerSource } from '../src/ledger';

// #2220: PostgreSQL evaluates the built paid-row filter on one row per (source, gold); each verdict must equal the memory
// store's `paidEntry`. Gold 0 and 5 cover the zero first-win receipt next to every source's paid case.
let pool: pg.Pool;
beforeAll(() => { if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL required'); pool = createPool(process.env.DATABASE_URL); });
afterAll(async () => { await pool.end(); });

const rows = LEDGER_SOURCES.flatMap(source => [0, 5].map(gold => ({ source, gold })));
/** The filter's verdict per row, in `rows` order. */
const sqlVerdicts = async (filter: string): Promise<boolean[]> => {
  const r = await pool.query<{ paid: boolean }>(
    `SELECT (${filter}) AS paid FROM unnest($1::text[], $2::int[]) WITH ORDINALITY AS v(source, gold, n) ORDER BY n`,
    [rows.map(r => r.source), rows.map(r => r.gold)]);
  return r.rows.map(x => x.paid);
};

describe('paid-row SQL filter on PostgreSQL (#2220)', () => {
  it('agrees with paidEntry for every ledger source, unpaid sources included', async () => {
    expect(await sqlVerdicts(PAID_ROW_SQL)).toEqual(rows.map(paidEntry));
    expect(rows.filter(r => UNPAID_SOURCES.includes(r.source)).length).toBeGreaterThan(0);
  });

  it('a source added to the unpaid list leaves the SQL paid rows too', async () => {
    const added: LedgerSource = 'match';
    expect(UNPAID_SOURCES).not.toContain(added);
    expect(await sqlVerdicts(paidRowSql([...UNPAID_SOURCES, added]))).toEqual(rows.map(r => paidEntry(r) && r.source !== added));
  });
});
