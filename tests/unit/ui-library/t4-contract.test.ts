import { loadCaseCatalog } from '../../../tools/ui-library/case-declarations';
const { caseDecls, obligations } = await loadCaseCatalog();
import { describe, expect, it } from 'vitest';
import { discover } from '../../../tools/ui-library/discover';
import { evaluateCoverage } from '../../../tools/ui-library/reconcile';
import { scanCandidates } from '../../../tools/ui-library/scan';
import { REQUIRED_ACCOUNT_CASES, STATUS_DOMAIN_PREFIXES } from '../../ui-library/t4-contract';

const owners = [
  'src/ui/screens/account.ts', 'src/ui/screens/admin.ts', 'src/ui/screens/replays.ts', 'src/ui/screens/replay-viewer.ts',
  'src/ui/screens/online-lobby.ts', 'src/ui/screens/online-status.ts', 'src/ui/screens/online-pause.ts',
  'src/ui/screens/online-quick-bar.ts', 'src/ui/screens/online-end.ts',
];
const candidates = discover(process.cwd(), scanCandidates);
const report = evaluateCoverage({ candidates, obligations, cases: caseDecls });
const statesOf = (id: string) => caseDecls.find(c => c.id === id)?.states ?? [];

describe('Scanner reads status domains declared as interface properties', () => {
  const file = 'src/ui/demo.ts';
  it('lists string-literal union properties of exported interfaces and ignores null and non-literal members', () => {
    const text = `export interface V { readonly status: 'idle' | 'busy'; role: 'host' | 'guest' | null; id: string; mixed: 'a' | number; one: 'x' }`;
    expect(scanCandidates(file, text).map(c => c.key).sort()).toEqual([
      `${file}#state:V.role.guest`, `${file}#state:V.role.host`, `${file}#state:V.status.busy`, `${file}#state:V.status.idle`,
    ]);
  });
});

describe('Account owners and status domains are mapped with no open static gap', () => {
  it.each(owners)('%s is scanned and has no open static gap', owner => {
    expect(candidates.some(c => c.file === owner), 'owner produces candidates').toBe(true);
    expect(report.gaps.filter(g => g.key.startsWith(`${owner}#`)).map(g => `${g.kind} ${g.key}`)).toEqual([]);
  });
  it.each(STATUS_DOMAIN_PREFIXES)('domain %s is discovered and fully mapped', prefix => {
    const members = candidates.filter(c => c.key.includes(`#${prefix}`));
    expect(members.length, 'domain members are scanned').toBeGreaterThan(0);
    expect(report.gaps.filter(g => g.key.includes(`#${prefix}`)).map(g => `${g.kind} ${g.key}`)).toEqual([]);
  });
  it('has no stale obligation', () => {
    expect(report.gaps.filter(g => g.kind === 'stale-obligation')).toEqual([]);
  });
});

describe('Account cases declare the named states', () => {
  it.each(Object.entries(REQUIRED_ACCOUNT_CASES))('%s', (id, required) => {
    expect(caseDecls.find(c => c.id === id), `case ${id} is declared`).toBeDefined();
    expect(statesOf(id)).toEqual(expect.arrayContaining([...required]));
  });
});
