import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findTestResults, keepFailureEvidence } from '../../../scripts/gate-keep.mjs';

const dirs: string[] = [];
const scratch = () => { const d = mkdtempSync(join(tmpdir(), 'gate-keep-')); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function tree(root: string) {
  mkdirSync(join(root, 'tests/visual/__out__/gate'), { recursive: true });
  writeFileSync(join(root, 'tests/visual/__out__/gate/engines.log'), 'FAILED 275\n');
  mkdirSync(join(root, 'tests/engines/test-results/run-a'), { recursive: true });
  writeFileSync(join(root, 'tests/engines/test-results/run-a/trace.zip'), 'zip');
  mkdirSync(join(root, 'test-results'), { recursive: true });
  writeFileSync(join(root, 'test-results/error-context.md'), 'visual');
  mkdirSync(join(root, 'node_modules/pkg/test-results'), { recursive: true });
}

describe('gate failure evidence', () => {
  it('finds test-results folders but not those inside node_modules', () => {
    const root = scratch(); tree(root);
    expect(findTestResults(root).map(p => p.slice(root.length + 1)).sort()).toEqual(['test-results', 'tests/engines/test-results']);
  });

  it('copies the step logs and every test-results folder out of the tree', () => {
    const root = scratch(), dest = join(scratch(), 'kept'); tree(root);
    const kept = keepFailureEvidence({ root, logDir: join(root, 'tests/visual/__out__/gate'), dest });
    expect(kept.sort()).toEqual(['logs', 'test-results', 'tests_engines_test-results']);
    rmSync(root, { recursive: true, force: true });   // the scratch tree goes away, the copy stays
    expect(readFileSync(join(dest, 'logs/engines.log'), 'utf8')).toBe('FAILED 275\n');
    expect(readFileSync(join(dest, 'tests_engines_test-results/run-a/trace.zip'), 'utf8')).toBe('zip');
    expect(readFileSync(join(dest, 'test-results/error-context.md'), 'utf8')).toBe('visual');
  });

  it('copes with a run that wrote no logs or results', () => {
    const root = scratch(), dest = join(scratch(), 'kept');
    expect(keepFailureEvidence({ root, logDir: join(root, 'missing'), dest })).toEqual([]);
  });
});
