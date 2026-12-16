import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// #2237: "which profiles does this stored save hold" has one definition. The collection readers live in
// `account-save-view.ts` only; no other server module exports one of their names with its own meaning.
// `pg-account-transaction.ts`'s `holdsProfile` is the SQL twin of the same rule (it reads `LIVE_PROFILE_DOC_SQL`).
const SRC = join(__dirname, '..', 'src');
const VIEW_NAMES = ['profileIdOf', 'profileIdsOf', 'holdsProfile', 'liveProfiles', 'statsProfileIds', 'namedProfileIds'];
const SQL_TWINS = new Set(['pg-account-transaction.ts:holdsProfile']);

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);

describe('account save view exports', () => {
  it('defines each save-view name in account-save-view.ts only', () => {
    const owners = new Map<string, string[]>();
    for (const f of files(SRC)) {
      const rel = f.slice(SRC.length + 1);
      for (const m of readFileSync(f, 'utf8').matchAll(/^export (?:const|(?:async )?function) (\w+)/gm)) {
        const name = m[1]!;
        if (!VIEW_NAMES.includes(name) || SQL_TWINS.has(`${rel}:${name}`)) continue;
        owners.set(name, [...(owners.get(name) ?? []), rel]);
      }
    }
    const misplaced = [...owners].filter(([, at]) => at.some(f => f !== 'account-save-view.ts'));
    expect(misplaced).toEqual([]);
    expect([...owners.keys()].sort()).toEqual(['holdsProfile', 'liveProfiles', 'namedProfileIds', 'profileIdOf', 'statsProfileIds']);
  });
});
