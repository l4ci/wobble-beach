import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSizeBudget, measureFirstLoads } from '../../../scripts/check-size-budget.mjs';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));

function fixture(budget: number, production = true): { dist: string; budgetFile: string } {
  const dist = mkdtempSync(join(tmpdir(), 'wb-size-'));
  dirs.push(dist);
  mkdirSync(join(dist, '.vite'));
  // Independent gzip members: an empty file is 20 bytes, "hello" is 25 bytes at level 9.
  writeFileSync(join(dist, 'index.html'), '');
  writeFileSync(join(dist, 'main.js'), 'hello');
  writeFileSync(join(dist, 'font.woff2'), '');
  writeFileSync(join(dist, '.vite/first-load.json'), JSON.stringify({ version: 1, production, entries: [
    { name: 'index.html (de)', files: ['index.html', 'main.js', 'font.woff2', 'main.js'] },
  ] }));
  const budgetFile = join(dist, 'budget.json');
  writeFileSync(budgetFile, JSON.stringify({ gzipBytes: budget }));
  return { dist, budgetFile };
}

describe('first-load gzip budget', () => {
  it('sums independently compressed files once and accepts exactly the recorded budget', () => {
    const { dist, budgetFile } = fixture(65);
    expect(measureFirstLoads(dist)[0]).toMatchObject({ gzipBytes: 65, files: [
      { file: 'main.js', gzipBytes: 25 }, { file: 'font.woff2', gzipBytes: 20 }, { file: 'index.html', gzipBytes: 20 },
    ] });
    expect(checkSizeBudget(dist, budgetFile).ok).toBe(true);
  });

  it('fails the CLI one byte over budget and names files, sizes and the intentional update path', () => {
    const { dist, budgetFile } = fixture(64);
    const result = spawnSync(process.execPath, [resolve('scripts/check-size-budget.mjs'), '--dist', dist, '--budget', budgetFile], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('65 gzip bytes / 64 budget');
    expect(result.stdout).toContain('OVER BUDGET: index.html (de) by 1 gzip bytes');
    expect(result.stdout).toContain('main.js: 25 gzip bytes');
    expect(result.stdout).toContain(`edit gzipBytes in ${budgetFile}`);
  });

  it('includes CSS-only font subsets once and ignores inline resources', () => {
    const { dist } = fixture(1000);
    writeFileSync(join(dist, 'extra.woff2'), '');
    writeFileSync(join(dist, 'main.css'), 'a{src:url("./extra.woff2")}b{src:url(font.woff2)}c{background:url(data:image/png;base64,AA)}');
    writeFileSync(join(dist, '.vite/first-load.json'), JSON.stringify({ version: 1, production: true, entries: [
      { name: 'page', files: ['index.html', 'main.js', 'main.css', 'font.woff2'] },
    ] }));
    expect(measureFirstLoads(dist)[0].files.map((f: { file: string }) => f.file).sort())
      .toEqual(['extra.woff2', 'font.woff2', 'index.html', 'main.css', 'main.js']);
    rmSync(join(dist, 'extra.woff2'));
    expect(() => measureFirstLoads(dist)).toThrow('extra.woff2');
  });

  it('rejects test builds, empty manifests, missing resources and invalid budgets', () => {
    const { dist, budgetFile } = fixture(65, false);
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('production first-load manifest');
    writeFileSync(join(dist, '.vite/first-load.json'), JSON.stringify({ version: 1, production: true, entries: [] }));
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('production first-load manifest');
    writeFileSync(join(dist, '.vite/first-load.json'), JSON.stringify({ version: 1, production: true, entries: [{ name: 'page', files: ['missing.js'] }] }));
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('missing.js');
    writeFileSync(budgetFile, '{"gzipBytes":0}');
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('Invalid gzipBytes budget');
  });
});
