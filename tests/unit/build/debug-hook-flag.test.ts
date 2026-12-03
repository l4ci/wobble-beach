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

function build(name: string, flag: string | undefined): string {
  const dir = join(out, name);
  const env = { ...process.env, NODE_ENV: 'production', WB_DEBUG_HOOK: flag };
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
        const entry = loads.find((e: { name: string }) => e.name === name)!;
        expect(entry, name).toBeDefined();
        const tables = entry.files.filter((f: { file: string }) => /\/lang-.*\.js$/.test(f.file)).map((f: { file: string }) => f.file);
        expect(tables).toHaveLength(lang === 'de' || lang === 'en' ? 1 : 3);
        expect(tables).toContainEqual(expect.stringMatching(new RegExp(`/lang-${lang}-.*\\.js$`)));
        expect(entry.files.filter((f: { file: string }) => f.file.endsWith('.woff2'))).toHaveLength(4);
        expect(entry.files.some((f: { file: string }) => f.file.endsWith('.css'))).toBe(true);
      }
    }
    const mismatch = loads.find((e: { name: string }) => e.name === 'pl/index.html (browser fr)')!;
    expect(mismatch.files.filter((f: { file: string }) => /\/lang-.*\.js$/.test(f.file))).toHaveLength(4);
    expect(checkSizeBudget(join(out, 'prod'), 'build/first-load-budget.json').ok).toBe(true);
  }, 180_000);
  it('a test build (WB_DEBUG_HOOK=1) installs the hook', () => {
    const js = build('test', '1');
    for (const fixture of FIXTURES) expect(js, fixture).toMatch(word(fixture));
    expect(() => measureFirstLoads(join(out, 'test'))).toThrow('production first-load manifest');
  }, 180_000);
});
