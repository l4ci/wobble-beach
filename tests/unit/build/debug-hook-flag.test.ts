import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { LANGS } from '../../../src/i18n/registry';
import { checkSizeBudget, measureFirstLoads } from '../../../scripts/check-size-budget.mjs';

/** Names only the debug hook (src/app/debug-hook.ts) defines: score fixtures that end a match at any score. */
const FIXTURES = ['setScore', 'setSetHistory', 'finishTournament'];
/** Whole-word match: `setScore` must not hit the unrelated `setScores`. */
const word = (name: string): RegExp => new RegExp(`\\b${name}\\b`);
const out = mkdtempSync(join(tmpdir(), 'wb-hook-'));
afterAll(() => rmSync(out, { recursive: true, force: true }));

/** All JS of a build under `dir`, joined. */
function bundle(dir: string): string {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.js'));
  return files.map(f => readFileSync(join(dir, f), 'utf8')).join('\n');
}

/** Builds the form players load (`VITE_API_ORIGIN=/api`, as deploy/Dockerfile.web gets it): the size limits are set for it. */
function build(name: string, flag: string | undefined): string {
  const dir = join(out, name);
  const env = { ...process.env, NODE_ENV: 'production', VITE_API_ORIGIN: '/api', WB_DEBUG_HOOK: flag };
  if (flag === undefined) delete env.WB_DEBUG_HOOK;
  execFileSync('node_modules/.bin/vite', ['build', '--outDir', dir, '--emptyOutDir'], { env, stdio: 'pipe' });
  return bundle(dir);
}

describe('debug hook build flag', () => {
  it('a production build has no debug hook, whatever the URL says', () => {
    const js = build('prod', undefined);
    for (const fixture of FIXTURES) expect(js, fixture).not.toMatch(word(fixture));
    const loads = measureFirstLoads(join(out, 'prod'));
    expect(loads).toHaveLength(LANGS.length * (LANGS.length + 1));
    for (const lang of LANGS) {
      for (const name of [`index.html (${lang})`, `${lang}/index.html`]) {
        const entry = loads.find(e => e.name === name)!;
        expect(entry, name).toBeDefined();
        const tables = entry.files.filter(f => /\/lang-.*\.js$/.test(f.file)).map(f => f.file);
        // Only the page's own table: de/en load on a missing key, never at startup (#2090).
        expect(tables).toHaveLength(1);
        expect(tables).toContainEqual(expect.stringMatching(new RegExp(`/lang-${lang}-.*\\.js$`)));
        // Both families preload latin; latin-ext loads only for a table that draws a latin-ext character.
        const fonts = entry.files.filter(f => f.file.endsWith('.woff2')).map(f => f.file);
        expect(fonts.filter(f => f.includes('-latin-ext-')), name).toHaveLength(lang === 'pl' || lang === 'tr' ? 2 : 0);
        expect(fonts.filter(f => !f.includes('-latin-ext-')), name).toHaveLength(2);
        expect(entry.files.some(f => f.file.endsWith('.css'))).toBe(true);
      }
    }
    const mismatch = loads.find(e => e.name === 'pl/index.html (browser fr)')!;
    expect(mismatch.files.filter(f => /\/lang-.*\.js$/.test(f.file))).toHaveLength(2);
    // The Polish browser table on a French page does not pull latin-ext: the page shows French.
    expect(loads.find(e => e.name === 'fr/index.html (browser pl)')!.files.some(f => f.file.includes('-latin-ext-'))).toBe(false);
    const budget = checkSizeBudget(join(out, 'prod'), 'build/first-load-budget.json');
    expect(budget.ok, budget.lines.filter(l => /^(OVER BUDGET|NO STAGE)/.test(l)).join('\n')).toBe(true);
  }, 180_000);
  it('a test build (WB_DEBUG_HOOK=1) installs the hook', () => {
    const js = build('test', '1');
    for (const fixture of FIXTURES) expect(js, fixture).toMatch(word(fixture));
    expect(() => measureFirstLoads(join(out, 'test'))).toThrow('production first-load manifest');
  }, 180_000);
});
