import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCaseCatalog } from '../../../tools/ui-library/case-declarations';
import { PER_STATE_CASES, UNWALKED_CASES } from '../../ui-library/declared-states-contract';

const { caseDecls } = await loadCaseCatalog();
const declared = new Set(caseDecls.map(c => c.id));

describe('The declared-state walk skips only named, explained cases', () => {
  it('names only declared cases, each in one list', () => {
    const named = [...PER_STATE_CASES, ...Object.keys(UNWALKED_CASES)];
    expect(named.filter(id => !declared.has(id)), 'stale entries').toEqual([]);
    expect(new Set(named).size).toBe(named.length);
  });
  it.each(Object.entries(UNWALKED_CASES))('%s names an existing spec that checks it instead', (_id, reason) => {
    const specs = reason.match(/tests\/ui-library\/[\w-]+\.spec\.ts/g) ?? [];
    expect(specs.length, 'reason names a spec').toBeGreaterThan(0);
    for (const spec of specs) expect(existsSync(spec), spec).toBe(true);
  });
  it('leaves every other declared case with states to the walk', () => {
    expect(caseDecls.filter(c => !c.states.length).map(c => c.id)).toEqual([]);
  });
});
