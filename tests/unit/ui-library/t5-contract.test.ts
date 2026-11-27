import { loadCaseCatalog } from '../../../tools/ui-library/case-declarations';
const { caseDecls, obligations } = await loadCaseCatalog();
import { describe, expect, it } from 'vitest';
import { discover } from '../../../tools/ui-library/discover';
import { evaluateCoverage } from '../../../tools/ui-library/reconcile';
import { scanCandidates } from '../../../tools/ui-library/scan';
import { DAYTIME_IDS, FACE_KINDS, REQUIRED_CHROME_CASES, SEASON_IDS, CHROME_OWNERS } from '../../ui-library/t5-contract';
import { DAYTIMES } from '../../../src/data/daytime';

const candidates = discover(process.cwd(), scanCandidates);
const report = evaluateCoverage({ candidates, obligations, cases: caseDecls });
const statesOf = (id: string) => caseDecls.find(c => c.id === id)?.states ?? [];
const exclusionOf = (key: string) => obligations.find(o => o.key === key)?.exclusion;

describe('Scanner reads markup in plain string literals', () => {
  it('finds the controls of an innerHTML string, not only of a template literal', () => {
    const text = `const d = document.createElement('dialog'); d.innerHTML = '<button id="a-stay"></button><p>x</p>';`;
    expect(scanCandidates('src/ui/demo.ts', text).map(c => c.key)).toEqual(['src/ui/demo.ts#control:button#a-stay']);
  });
  it('lists the navigation-leave dialog buttons as candidates', () => {
    const keys = candidates.map(c => c.key);
    expect(keys).toContain('src/ui/components/navigation-leave.ts#control:button#navigation-stay');
    expect(keys).toContain('src/ui/components/navigation-leave.ts#control:button#navigation-confirm-leave');
  });
});

describe('Chrome owners are scanned and mapped with no open static gap', () => {
  it.each(CHROME_OWNERS)('%s', owner => {
    expect(candidates.some(c => c.file === owner), 'owner produces candidates').toBe(true);
    expect(report.gaps.filter(g => g.key.startsWith(`${owner}#`)).map(g => `${g.kind} ${g.key}`)).toEqual([]);
  });
  it('has no gap at all', () => {
    expect(report.gaps.map(g => `${g.kind} ${g.key}`)).toEqual([]);
  });
});

describe('Chrome cases declare the named states', () => {
  it.each(Object.entries(REQUIRED_CHROME_CASES))('%s', (id, required) => {
    expect(caseDecls.find(c => c.id === id), `case ${id} is declared`).toBeDefined();
    expect(statesOf(id)).toEqual(expect.arrayContaining([...required]));
  });
});

describe('Canvas cases replace the canvas-only exclusions with real canvas cases', () => {
  it('lists every daytime, season and face as a state of a canvas case', () => {
    expect([...DAYTIME_IDS]).toEqual([...DAYTIMES]);
    for (const d of DAYTIME_IDS) expect(exclusionOf(`src/data/daytime.ts#state:Daytime.${d}`), d).toBeUndefined();
    for (const s of SEASON_IDS) expect(exclusionOf(`src/data/seasons.ts#state:SeasonId.${s}`), s).toBeUndefined();
    for (const f of FACE_KINDS) expect(exclusionOf(`src/storage/replay-codec.ts#state:ReplayFace.kind.${f}`), f).toBeUndefined();
  });
});
