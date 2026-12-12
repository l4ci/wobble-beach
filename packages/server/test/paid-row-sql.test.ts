import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEDGER_SOURCES, PAID_ROW_SQL, UNPAID_SOURCES } from '../src/ledger';

// #2220: the SQL reads of paid ledger rows take their filter from `PAID_ROW_SQL`, built from `UNPAID_SOURCES`, so a source added
// to the list alone changes the memory read (`paidEntry`) and every PostgreSQL read. A hand-written copy of the list in SQL
// would let them differ again. `paid-row-sql.int.test.ts` checks the built filter against `paidEntry` on PostgreSQL.
const SRC = new URL('../src/', import.meta.url);
const sqlFiles = readdirSync(SRC).filter(f => f.endsWith('.ts')).map(f => ({ file: f, text: readFileSync(new URL(f, SRC), 'utf8') }));

describe('paid-row SQL filter (#2220)', () => {
  it('no server source compares the ledger source with an unpaid source in SQL', () => {
    // SQL `source='held'` or `source <> 'held'`; TypeScript's `source === 'held'` does not match.
    const sqlCompare = (s: string) => new RegExp(`source\\s*(?:<>|!=|=)\\s*'${s}'`, 'i');
    const copies = sqlFiles.flatMap(({ file, text }) => UNPAID_SOURCES.filter(s => sqlCompare(s).test(text)).map(s => `${file}: '${s}'`));
    expect(copies).toEqual([]);
  });

  it('no server source hand-writes a NOT IN filter on the ledger source', () => {
    const copies = sqlFiles.filter(({ text }) => /source\s+NOT\s+IN\s*\(\s*'/i.test(text)).map(({ file }) => file);
    expect(copies).toEqual([]);
  });

  it('the built filter is the hand-written one it replaced, so the paid row sets do not change', () => {
    expect(PAID_ROW_SQL).toBe("source NOT IN ('held','preopen') AND NOT (source='first-win' AND gold=0)");
  });

  it('every unpaid source is a ledger source, so the filter names only values the source check allows', () => {
    expect(UNPAID_SOURCES.filter(s => !(LEDGER_SOURCES as readonly string[]).includes(s))).toEqual([]);
  });
});
