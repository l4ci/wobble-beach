import { beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { discover, SOURCE_ROOTS } from '../../../tools/ui-library/discover';
import { evaluateCoverage, scanCandidates } from '../../../tools/ui-library/coverage';
import type { CaseDecl, Candidate, CoverageInput, Obligation } from '../../../tools/ui-library/types';

const SCREEN = 'src/ui/screens/demo.ts';
const SOURCE = `
import type { ScreenDef } from '../router';
const HTML = \`<div id="m-demo" class="cv" hidden>
  <button id="demo-save" class="primary"></button>
  <button id="demo-delete" class="danger"></button>
</div>\`;
export const DEMO_DEF: ScreenDef = { id: 'm-demo', group: 'menu', primary: 'demo-save' };
export type DemoStatus = 'idle' | 'loading' | 'error';
export const DEMO_COLORS = { Orange: 1, Blau: 2 } as const;
`;
const keys = (list: readonly Candidate[]) => list.map(c => c.key).sort();
const cand = (kind: Candidate['kind'], id: string, label: string): Candidate => ({ key: `${SCREEN}#${id}`, kind, file: SCREEN, label });
// Hand-listed (not scanned) so the reconciliation tests do not depend on the scanner.
const base: Candidate[] = [
  cand('screen', 'screen:m-demo', 'm-demo'),
  cand('control', 'control:button#demo-save', 'button#demo-save'), cand('control', 'control:button#demo-delete', 'button#demo-delete'),
  cand('state-member', 'state:DemoStatus.idle', 'DemoStatus.idle'), cand('state-member', 'state:DemoStatus.loading', 'DemoStatus.loading'),
  cand('state-member', 'state:DemoStatus.error', 'DemoStatus.error'),
  cand('registry-item', 'registry:DEMO_COLORS.Orange', 'DEMO_COLORS.Orange'), cand('registry-item', 'registry:DEMO_COLORS.Blau', 'DEMO_COLORS.Blau'),
];
const grow = (...more: Candidate[]) => [...base, ...more];

function mapping(extra: Partial<Record<string, Partial<Obligation>>> = {}): { obligations: Obligation[]; cases: CaseDecl[] } {
  const cases: CaseDecl[] = [
    { id: 'demo-screen', states: ['default', 'loading', 'error', 'idle'] },
    { id: 'demo-delete-confirm', states: ['armed', 'confirm-disabled', 'confirmed'] },
  ];
  const obligations = base.map((c): Obligation => {
    const delta = extra[c.key] ?? {};
    if (c.key.endsWith('control:button#demo-delete')) return { key: c.key, family: 'button', states: ['armed', 'confirm-disabled', 'confirmed'], cases: ['demo-delete-confirm'], ...delta };
    if (c.key.includes('#state:')) return { key: c.key, states: [c.label.split('.')[1]], cases: ['demo-screen'], ...delta };
    return { key: c.key, family: 'button', states: ['default'], cases: ['demo-screen'], ...delta };
  });
  return { obligations, cases };
}
const evaluate = (patch: Partial<CoverageInput> = {}) => evaluateCoverage({ candidates: base, ...mapping(), ...patch });
const kinds = (r: ReturnType<typeof evaluate>) => r.gaps.map(g => `${g.kind}:${g.key}`);

describe('library-first module coverage', () => {
  it.each(['components', 'screens'])('requires a catalog entry for a new text-only %s module', directory => {
    const root = mkdtempSync(join(tmpdir(), 'wobble-ui-coverage-'));
    const file = `src/ui/${directory}/notice.ts`;
    try {
      for (const source of SOURCE_ROOTS) {
        const path = join(root, source);
        if (source.endsWith('.ts') || source.endsWith('.html')) {
          mkdirSync(dirname(path), { recursive: true });
          writeFileSync(path, '');
        } else mkdirSync(path, { recursive: true });
      }
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), `export function mountNotice(host: HTMLElement) { host.textContent = 'Hello'; }`);
      const candidates = discover(root, scanCandidates);
      const input = { candidates, obligations: [], cases: [{ id: 'notice', states: ['default'] }] };
      expect(evaluateCoverage(input).gaps).toEqual([
        expect.objectContaining({ kind: 'unmapped-candidate', key: `${file}#ui-module` }),
      ]);
      const obligation = { key: `${file}#ui-module`, states: ['default'], cases: ['notice'] };
      expect(evaluateCoverage({ ...input, obligations: [obligation] }).gaps).toEqual([]);
      expect(evaluateCoverage({ ...input, obligations: [obligation], cases: [] }).gaps).toEqual([
        expect.objectContaining({ kind: 'unknown-case', key: `${file}#ui-module` }),
      ]);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });
});

describe('AST candidate scan reads producers, not file names', () => {
  it('keeps canonical screen definitions visible to catalog coverage', () => {
    expect(keys(scanCandidates(SCREEN, `export const DEMO_DEF: ScreenDef = screenDef('m-demo');`)))
      .toEqual([`${SCREEN}#screen:m-demo`]);
  });
  it('finds screen ids, template controls, state union members and registry items', () => {
    expect(keys(scanCandidates(SCREEN, SOURCE))).toEqual([
      `${SCREEN}#control:button#demo-delete`, `${SCREEN}#control:button#demo-save`,
      `${SCREEN}#registry:DEMO_COLORS.Blau`, `${SCREEN}#registry:DEMO_COLORS.Orange`,
      `${SCREEN}#screen:m-demo`,
      `${SCREEN}#state:DemoStatus.error`, `${SCREEN}#state:DemoStatus.idle`, `${SCREEN}#state:DemoStatus.loading`,
    ]);
  });
  it('finds a control created in code and keys it by tag and enclosing function', () => {
    const found = scanCandidates(SCREEN, `export function mountThing() { const b = document.createElement('button'); b.className = 'x'; }`);
    expect(keys(found)).toEqual([`${SCREEN}#control:create:button@mountThing`]);
  });
  it('ignores tags in comments and strings without markup; reads markup held in plain strings', () => {
    const text = `// <button id="ghost"></button>\nconst x = 'plain text, a < b';\nconst y = 'a <button id="held"></button>';\nconst T = \`<button id="real"></button>\`;`;
    expect(keys(scanCandidates(SCREEN, text)).sort()).toEqual([`${SCREEN}#control:button#held`, `${SCREEN}#control:button#real`]);
  });
  it('scans the real credits screen id and the shared close X module', () => {
    // The credits card is fetched when first opened, so its router entry lives with the other lazy screens (#1878).
    const file = 'src/ui/screens/defs.ts';
    const found = keys(scanCandidates(file, readFileSync(file, 'utf8')));
    expect(found).toContain(`${file}#screen:m-credits`);
    const x = 'src/ui/components/close-button.ts';
    expect(keys(scanCandidates(x, readFileSync(x, 'utf8')))).toContain(`${x}#control:button.pclose`);
  });
});

describe('coverage reconciliation (mutations of an otherwise covered owner)', () => {
  it('a complete mapping has no gaps and distinct counts', () => {
    const r = evaluate();
    expect(r.gaps).toEqual([]);
    expect(r.counts).toEqual({ discovered: 8, declared: 8, rendered: 0, verified: 0 });
  });
  it('an unlisted new screen is a specific unmapped-candidate gap', () => {
    const grown = grow(cand('screen', 'screen:m-other', 'm-other'));
    expect(kinds(evaluate({ candidates: grown }))).toEqual([`unmapped-candidate:${SCREEN}#screen:m-other`]);
  });
  it('a new button inside an already mapped screen is a gap even though the screen entry exists', () => {
    const grown = grow(cand('control', 'control:button#demo-extra', 'button#demo-extra'));
    expect(kinds(evaluate({ candidates: grown }))).toEqual([`unmapped-candidate:${SCREEN}#control:button#demo-extra`]);
  });
  it('a new union member is a gap', () => {
    const grown = grow(cand('state-member', 'state:DemoStatus.offline', 'DemoStatus.offline'));
    expect(kinds(evaluate({ candidates: grown }))).toEqual([`unmapped-candidate:${SCREEN}#state:DemoStatus.offline`]);
  });
  it('an unmapped registry item is a gap', () => {
    const grown = grow(cand('registry-item', 'registry:DEMO_COLORS.Gruen', 'DEMO_COLORS.Gruen'));
    expect(kinds(evaluate({ candidates: grown }))).toEqual([`unmapped-candidate:${SCREEN}#registry:DEMO_COLORS.Gruen`]);
  });
  it('removing a state from a covered family fails while the owner entry still exists', () => {
    const m = mapping();
    const cases = m.cases.map(c => c.id === 'demo-delete-confirm' ? { ...c, states: ['armed', 'confirmed'] } : c);
    const r = evaluate({ cases });
    expect(r.gaps).toEqual([{ kind: 'missing-state', key: `${SCREEN}#control:button#demo-delete`, detail: expect.stringContaining('confirm-disabled') }]);
  });
  it('a removed case is reported as unknown-case, an empty case list as no-case', () => {
    const m = mapping();
    expect(kinds(evaluate({ cases: m.cases.filter(c => c.id !== 'demo-delete-confirm') }))).toEqual([`unknown-case:${SCREEN}#control:button#demo-delete`]);
    const bare = m.obligations.map(o => o.key.endsWith('#demo-save') ? { ...o, cases: [] } : o);
    expect(kinds(evaluate({ obligations: bare }))).toEqual([`no-case:${SCREEN}#control:button#demo-save`]);
  });
  it('an obligation whose source candidate vanished is stale', () => {
    const shrunk = base.filter(c => !c.key.endsWith('#demo-delete'));
    expect(kinds(evaluate({ candidates: shrunk }))).toEqual([`stale-obligation:${SCREEN}#control:button#demo-delete`]);
  });
});

describe('exclusions and aliases stay narrow', () => {
  const del = `${SCREEN}#control:button#demo-delete`;
  const withExclusion = (reason: string) => mapping({ [del]: { states: [], cases: [], exclusion: { reason } } }).obligations;
  it.each(['default covered', 'n/a', 'todo', 'covered elsewhere', ''])('rejects blanket reason %j', reason => {
    expect(kinds(evaluate({ obligations: withExclusion(reason) }))).toEqual([`weak-exclusion:${del}`]);
  });
  it('accepts a specific nonvisual reason and keeps it out of the declared count', () => {
    const r = evaluate({ obligations: withExclusion('Hidden duplicate id kept only for legacy deep links; renders no pixels and has no handler.') });
    expect(r.gaps).toEqual([]);
    expect(r.counts.declared).toBe(7);
  });
  it('an alias must point at a discovered candidate with a reason', () => {
    const alias = (of: string) => mapping({ [del]: { states: [], cases: [], alias: { of, reason: 'Same DOM node re-created by the shared confirm helper at runtime.' } } }).obligations;
    expect(evaluate({ obligations: alias(`${SCREEN}#control:button#demo-save`) }).gaps).toEqual([]);
    expect(kinds(evaluate({ obligations: alias(`${SCREEN}#control:button#nowhere`) }))).toEqual([`bad-alias:${del}`]);
  });
});

describe('declared, rendered and verified are separate evidence', () => {
  it('static mode never reports rendered or verified', () => {
    expect(evaluate().counts).toMatchObject({ declared: 8, rendered: 0, verified: 0 });
  });
  it('a declared case that did not render is an unrendered gap in runtime mode', () => {
    const r = evaluate({ rendered: new Set(['demo-screen']), verified: new Set(['demo-screen']) });
    expect(kinds(r)).toEqual([`unrendered:${SCREEN}#control:button#demo-delete`]);
    expect(r.counts).toEqual({ discovered: 8, declared: 8, rendered: 7, verified: 7 });
  });
  it('rendered but not behavior-verified is an unverified gap', () => {
    const r = evaluate({ rendered: new Set(['demo-screen', 'demo-delete-confirm']), verified: new Set(['demo-screen']) });
    expect(kinds(r)).toEqual([`unverified:${SCREEN}#control:button#demo-delete`]);
    expect(r.counts.rendered).toBe(8);
    expect(r.counts.verified).toBe(7);
  });
});

describe('CLI checker', () => {
  // One spawn per mode, run side by side before the tests: each spawn walks the whole catalog, so
  // spawning inside a test body pushes it past the 5 s test timeout when the gate loads the machine.
  type Run = { status: number; stdout: string; stderr: string };
  const run = (...args: string[]) => new Promise<Run>((resolve) => {
    execFile(process.execPath, ['scripts/check-ui-library.mjs', ...args], { encoding: 'utf8', cwd: process.cwd() }, (err, stdout, stderr) => {
      resolve({ status: err ? (typeof err.code === 'number' ? err.code : -1) : 0, stdout, stderr });
    });
  });
  let strict: Run;
  let progress: Run;
  // Each spawn needs about 2.5 s alone. In the full unit run every core is busy, and the two spawns passed the 10 s default hook
  // timeout (4 red runs on 2026-12-19). The budget covers process start under that load; the assertions below judge the output.
  beforeAll(async () => { [strict, progress] = await Promise.all([run(), run('--progress')]); }, 60_000);
  it('strict mode exits 0 exactly when no gap remains, and otherwise names every gap', () => {
    const r = strict;
    const open = /remaining gaps\s+(\d+)/i.exec(r.stdout)?.[1];
    expect(open).toBeDefined();
    expect(r.status).toBe(Number(open) === 0 ? 0 : 1);
    if (Number(open) > 0) expect(r.stdout + r.stderr).toMatch(/unmapped-candidate|missing-state|stale-obligation/);
  });
  it('--progress exits 0 and prints four distinct counters plus the remaining gap total', () => {
    const r = progress;
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/discovered\s+\d+/);
    expect(r.stdout).toMatch(/declared\s+\d+/);
    expect(r.stdout).toMatch(/rendered\s+0\b.*not run/i);
    expect(r.stdout).toMatch(/verified\s+0\b.*not run/i);
    expect(r.stdout).toMatch(/remaining gaps\s+\d+/i);
    expect(r.stdout).not.toMatch(/complete|100%/i);
  });
});
