import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { (globalThis as { matchMedia?: unknown }).matchMedia = () => ({ matches: false }); });
vi.mock('virtual:ui-library-scaffold', () => ({ default: '' }));

import { loadCaseCatalog } from '../../../tools/ui-library/case-declarations';
import { caseDeclDrift } from '../../../tools/ui-library/reconcile';

const directory = 'tools/ui-library/cases';
const groups = readdirSync(directory).filter(name => name.endsWith('.ts') && !name.endsWith('.decl.ts'));

describe('case group declarations', () => {
  it('shares canonical state arrays with the executable manifest', async () => {
    const declarations = (await loadCaseCatalog()).caseDecls;
    // Load the manifest from the same module registry as the declarations: after another test's
    // vi.resetModules, a static import would still hold the old graph's state arrays.
    const { cases } = await import('../../../tools/ui-library/manifest');
    expect(caseDeclDrift(declarations, cases)).toEqual([]);
    for (const entry of declarations) expect(cases.find(c => c.id === entry.id)?.states, entry.id).toBe(entry.states);
  });
  it('rejects groups with missing or duplicate order or missing catalogCases', async () => {
    try {
      for (const [group, error] of [
        [{ order: undefined, catalogCases: [] }, /needs numeric order and catalogCases exports/],
        [{ order: 0, catalogCases: [] }, /share an order/],
        [{ order: 20, catalogCases: undefined }, /needs numeric order and catalogCases exports/],
      ] as const) {
        vi.resetModules();
        vi.doMock('../../../tools/ui-library/cases/legal.ts', () => group);
        await expect(import('../../../tools/ui-library/manifest')).rejects.toThrow(error);
      }
    } finally {
      vi.doUnmock('../../../tools/ui-library/cases/legal.ts');
      vi.resetModules();
    }
  });
  it('keeps the Node-readable declarations beside every executable case group', () => {
    const files = readdirSync(directory);
    expect(groups.filter(name => !files.includes(name.replace('.ts', '.decl.ts')))).toEqual([]);
  });
  it('keeps only cross-group obligations in the central list; a group-specific one lives in its group (#1985)', async () => {
    const groupOf = new Map<string, string>();
    for (const name of readdirSync(directory).filter(file => file.endsWith('.decl.ts'))) {
      const group = await import(`../../../${directory}/${name}`) as { caseDecls: readonly { id: string }[] };
      for (const decl of group.caseDecls) groupOf.set(decl.id, name);
    }
    const { obligations: central } = await import('../../../tools/ui-library/obligations');
    const local = central.filter(o => !o.exclusion && new Set(o.cases.map(id => groupOf.get(id))).size === 1);
    expect(local.map(o => `${o.key} -> ${groupOf.get(o.cases[0])}`)).toEqual([]);
  });
});

// Exercise the real Node checker with a new group, without loading browser code or editing a central list.

const fixture = mkdtempSync(join(tmpdir(), 'wobble-case-declarations-'));
const owner = 'src/ui/components/local-case.ts';
const mappings = ['ui-module', 'control:button#local-save', 'state:LocalState.idle', 'state:LocalState.busy'].map(id => ({
  key: `${owner}#${id}`, states: ['idle'], cases: ['local-case'],
}));
function declareLocal(obligations = mappings, states = ['idle']): void {
  writeFileSync(join(fixture, 'tools/ui-library/cases/local-case.decl.ts'), `
    export const order = 100;
    export const caseDecls = [{ id: 'local-case', states: ${JSON.stringify(states)} }];
    export const obligations = ${JSON.stringify(obligations)};
  `);
}
const check = () => spawnSync(process.execPath, ['scripts/check-ui-library.mjs'], { cwd: fixture, encoding: 'utf8' });

beforeAll(() => {
  for (const directory of ['src', 'tools/ui-library']) cpSync(directory, join(fixture, directory), { recursive: true });
  mkdirSync(join(fixture, 'scripts'));
  cpSync('scripts/check-ui-library.mjs', join(fixture, 'scripts/check-ui-library.mjs'));
  cpSync('index.html', join(fixture, 'index.html'));
  cpSync('tsconfig.json', join(fixture, 'tsconfig.json'));
  writeFileSync(join(fixture, 'package.json'), '{"type":"module"}');
  symlinkSync(resolve('node_modules'), join(fixture, 'node_modules'), 'dir');
  writeFileSync(join(fixture, owner), `export const markup = '<button id="local-save">Save</button>';\nexport type LocalState = 'idle' | 'busy';`);
});
afterAll(() => { rmSync(fixture, { recursive: true, force: true }); });

describe('Node checker declaration seam', () => {
  it('discovers a new group with local source mappings and no central edit', () => {
    declareLocal();
    const result = check();
    expect(result.stdout + result.stderr).toContain('remaining gaps 0');
    expect(result.status).toBe(0);
  });
  it.each(mappings)('rejects the unmapped candidate $key', missing => {
    declareLocal(mappings.filter(mapping => mapping.key !== missing.key));
    const result = check();
    expect(result.stdout + result.stderr).toContain(`unmapped-candidate ${missing.key}`);
    expect(result.status).toBe(1);
  });
  it('rejects a required state removed from a local declaration', () => {
    declareLocal(mappings, []);
    const result = check();
    expect(result.stdout + result.stderr).toContain('missing-state');
    expect(result.stdout + result.stderr).toContain('idle');
    expect(result.status).toBe(1);
  });
});
