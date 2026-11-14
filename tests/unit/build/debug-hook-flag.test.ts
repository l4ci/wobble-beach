import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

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
  }, 180_000);
  it('a test build (WB_DEBUG_HOOK=1) installs the hook', () => {
    const js = build('test', '1');
    for (const fixture of FIXTURES) expect(js, fixture).toMatch(word(fixture));
  }, 180_000);
});
