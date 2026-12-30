import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkSizeBudget, measureFirstLoads, measureStages } from '../../../scripts/check-size-budget.mjs';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach(dir => rmSync(dir, { recursive: true, force: true })));

type Limits = { menu: number; 'game-view': number; arenas: number; screen: number; language: number; 'admin-texts': number; parts: number };
const LIMITS: Limits = { menu: 1000, 'game-view': 0, arenas: 0, screen: 1000, language: 1000, 'admin-texts': 1000, parts: 1000 };

/** The CSS of a two-subset font family, latin declared last as the build emits it. */
const FONT_CSS = '@font-face{font-family:F;src:url(./ext.woff2) format("woff2");unicode-range:U+0100-02BA}'
  + '@font-face{font-family:F;src:url(./latin.woff2) format("woff2");unicode-range:U+0000-00FF,U+0131,U+0152-0153}';

function manifest(dist: string, extra: Record<string, unknown> = {}): void {
  writeFileSync(join(dist, '.vite/first-load.json'), JSON.stringify({
    version: 2, production: true, apiOrigin: '/api',
    entries: [{ name: 'index.html (de)', lang: 'de', files: ['index.html', 'main.js', 'font.woff2', 'main.js'] }],
    stages: { 'game-view': [], arenas: [], screen: [{ name: 'stats', files: ['stats.js'] }], language: [{ name: 'de', files: ['de.js'] }], 'admin-texts': [{ name: 'de', files: ['de-admin.js'] }], parts: [{ name: 'tophat', files: ['tophat.js'] }] },
    unstaged: [],
    ...extra,
  }));
}

function fixture(limits: Partial<Limits> = {}, production = true): { dist: string; budgetFile: string } {
  const dist = mkdtempSync(join(tmpdir(), 'wb-size-'));
  dirs.push(dist);
  mkdirSync(join(dist, '.vite'));
  // Independent gzip members: an empty file is 20 bytes, "hello" is 25 bytes at level 9.
  writeFileSync(join(dist, 'index.html'), '');
  writeFileSync(join(dist, 'main.js'), 'hello');
  writeFileSync(join(dist, 'font.woff2'), '');
  writeFileSync(join(dist, 'stats.js'), 'hello');
  writeFileSync(join(dist, 'de.js'), '');
  writeFileSync(join(dist, 'de-admin.js'), 'hello');
  writeFileSync(join(dist, 'tophat.js'), 'hello');
  manifest(dist, { production });
  const budgetFile = join(dist, 'budget.json');
  writeFileSync(budgetFile, JSON.stringify({ version: 2, stages: Object.fromEntries(Object.entries({ ...LIMITS, ...limits }).map(([k, v]) => [k, { gzipBytes: v }])) }));
  return { dist, budgetFile };
}

describe('first-load gzip budget per stage', () => {
  it('sums independently compressed files once and accepts exactly each stage limit', () => {
    const { dist, budgetFile } = fixture({ menu: 65, screen: 25, language: 20, parts: 25 });
    expect(measureFirstLoads(dist)[0]).toMatchObject({ gzipBytes: 65, files: [
      { file: 'main.js', gzipBytes: 25 }, { file: 'font.woff2', gzipBytes: 20 }, { file: 'index.html', gzipBytes: 20 },
    ] });
    expect(measureStages(dist)).toMatchObject({
      menu: [{ name: 'index.html (de)', gzipBytes: 65 }], 'game-view': [],
      screen: [{ name: 'stats', gzipBytes: 25 }], language: [{ name: 'de', gzipBytes: 20 }], parts: [{ name: 'tophat', gzipBytes: 25 }],
    });
    expect(checkSizeBudget(dist, budgetFile).ok).toBe(true);
  });

  it('fails the CLI one byte over a lazy stage and names the stage, row, files and the update path', () => {
    const { dist, budgetFile } = fixture({ screen: 24 });
    const result = spawnSync(process.execPath, [resolve('scripts/check-size-budget.mjs'), '--dist', dist, '--budget', budgetFile], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('screen stats: 25 / 24 gzip bytes');
    expect(result.stdout).toContain('OVER BUDGET: screen stats by 1 gzip bytes');
    expect(result.stdout).toContain('stats.js: 25 gzip bytes');
    expect(result.stdout).toContain('index.html (de): 65 / 1000 gzip bytes');
    expect(result.stdout).toContain(`stages.screen.gzipBytes in ${budgetFile}`);
  });

  it('fails one byte over the parts stage (#2091) and names the part row', () => {
    const { dist, budgetFile } = fixture({ parts: 24 });
    const result = checkSizeBudget(dist, budgetFile);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain('OVER BUDGET: parts tophat by 1 gzip bytes');
    expect(result.lines).toContain(`To change a limit intentionally, review these sizes and edit stages.parts.gzipBytes in ${budgetFile}; commit that budget change.`);
  });

  it('fails one byte over the admin texts (#3129), whatever room the other texts have', () => {
    const { dist, budgetFile } = fixture({ 'admin-texts': 24 });
    const result = checkSizeBudget(dist, budgetFile);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain('OVER BUDGET: admin-texts de by 1 gzip bytes');
  });

  it('fails when a lazy chunk belongs to no stage', () => {
    const { dist, budgetFile } = fixture();
    manifest(dist, { unstaged: ['assets/match.js'] });
    const result = checkSizeBudget(dist, budgetFile);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain('NO STAGE: assets/match.js is loaded later but belongs to no load stage (vite.config.ts stageOf)');
  });

  it('counts a CSS-only font subset only when the displayed language table draws a character with it', () => {
    const { dist } = fixture();
    writeFileSync(join(dist, 'ext.woff2'), 'ext');
    writeFileSync(join(dist, 'latin.woff2'), '');
    writeFileSync(join(dist, 'main.css'), `${FONT_CSS}c{background:url(data:image/png;base64,AA)}d{background:url(bg.png)}`);
    writeFileSync(join(dist, 'bg.png'), '');
    // `ı` and `œ` sit in both ranges; the later-declared latin face draws them, so they fetch no latin-ext.
    writeFileSync(join(dist, 'fr.js'), 'export const fr={a:"cœur ı"}');
    writeFileSync(join(dist, 'pl.js'), 'export const pl={a:"pi\\u0142ka"}');
    manifest(dist, {
      entries: [
        { name: 'fr/index.html (browser pl)', lang: 'fr', files: ['index.html', 'main.css', 'fr.js', 'pl.js'] },
        { name: 'pl/index.html', lang: 'pl', files: ['index.html', 'main.css', 'pl.js'] },
      ],
      stages: { 'game-view': [], arenas: [], screen: [], language: [{ name: 'fr', files: ['fr.js'] }, { name: 'pl', files: ['pl.js'] }] },
    });
    const [fr, pl] = measureFirstLoads(dist).map(e => e.files.map(f => f.file).sort());
    expect(fr).toEqual(['bg.png', 'fr.js', 'index.html', 'latin.woff2', 'main.css', 'pl.js']);
    expect(pl).toEqual(['bg.png', 'ext.woff2', 'index.html', 'latin.woff2', 'main.css', 'pl.js']);
  });

  it('always counts a font the HTML preloads and fails on a missing resource', () => {
    const { dist } = fixture();
    writeFileSync(join(dist, 'main.css'), FONT_CSS);
    writeFileSync(join(dist, 'latin.woff2'), '');
    writeFileSync(join(dist, 'ext.woff2'), '');
    writeFileSync(join(dist, 'de.js'), 'export const de={a:"Ball"}');
    manifest(dist, { entries: [{ name: 'page', lang: 'de', files: ['index.html', 'main.css', 'ext.woff2'] }] });
    expect(measureFirstLoads(dist)[0].files.map(f => f.file).sort()).toEqual(['ext.woff2', 'index.html', 'latin.woff2', 'main.css']);
    rmSync(join(dist, 'latin.woff2'));
    expect(() => measureFirstLoads(dist)).toThrow('latin.woff2');
  });

  it('rejects a build without the account server address: players never load that form (#2973)', () => {
    const { dist, budgetFile } = fixture();
    for (const apiOrigin of ['', undefined, 'https://other.example']) {
      manifest(dist, { apiOrigin });
      expect(() => checkSizeBudget(dist, budgetFile), String(apiOrigin)).toThrow('VITE_API_ORIGIN=/api');
    }
    manifest(dist);
    expect(checkSizeBudget(dist, budgetFile).ok).toBe(true);
  });

  it('rejects test builds, empty or old manifests, missing resources and invalid budgets', () => {
    const { dist, budgetFile } = fixture({}, false);
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('production first-load manifest');
    manifest(dist, { entries: [] });
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('production first-load manifest');
    manifest(dist, { version: 1 });
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('production first-load manifest');
    manifest(dist, { entries: [{ name: 'page', lang: 'de', files: ['missing.js'] }] });
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('missing.js');
    manifest(dist);
    writeFileSync(budgetFile, '{"gzipBytes":560600}');
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('Invalid budget');
    writeFileSync(budgetFile, JSON.stringify({ version: 2, stages: { menu: { gzipBytes: 1 }, 'game-view': { gzipBytes: -1 }, screen: { gzipBytes: 1 }, language: { gzipBytes: 1 }, parts: { gzipBytes: 1 } } }));
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('Invalid budget for stage game-view');
    writeFileSync(budgetFile, JSON.stringify({ version: 2, stages: { menu: { gzipBytes: 1 }, screen: { gzipBytes: 1 }, language: { gzipBytes: 1 } } }));
    expect(() => checkSizeBudget(dist, budgetFile)).toThrow('Invalid budget for stage game-view');
  });
});
