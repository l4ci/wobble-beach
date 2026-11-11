import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Guard: commands that deploy scripts run inside the runtime `api` image must exist there.
// The runtime image holds only the esbuild bundles in dist/ (packages/server/Dockerfile).
const entries = (() => {
  const build = JSON.parse(readFileSync('packages/server/package.json', 'utf8')).scripts.build as string;
  const list = /^esbuild\s+(.*?)\s+--/.exec(build)?.[1] ?? '';
  return list.split(/\s+/).map(f => /^src\/(.+)\.ts$/.exec(f)?.[1]).filter((n): n is string => !!n);
})();
const scripts = readdirSync('deploy').filter(f => f.endsWith('.sh')).map(f => [f, readFileSync(`deploy/${f}`, 'utf8')] as const);
const apiLines = (text: string) => text.split('\n').filter(l => !l.trim().startsWith('#') && /\b(run|exec)\b.*\bapi\b/.test(l));
const migrateSh = () => scripts.find(([f]) => f === 'migrate.sh')![1];

describe('deploy scripts and the runtime api image', () => {
  it('finds the esbuild entries', () => {
    expect(entries).toEqual(expect.arrayContaining(['main', 'migrate']));
  });

  it('every node dist/<name>.mjs run in the api image is an esbuild entry', () => {
    for (const [file, text] of scripts) {
      for (const line of apiLines(text)) {
        for (const m of line.matchAll(/\bnode\s+dist\/([\w-]+)\.mjs/g)) expect(entries, `${file}: ${line.trim()}`).toContain(m[1]);
      }
    }
  });

  it('no api command in a deploy script needs tsx, pnpm or a source file', () => {
    for (const [file, text] of scripts) {
      for (const line of apiLines(text)) {
        expect(line, `${file}: ${line.trim()}`).not.toMatch(/\btsx\b|\bpnpm\b|node_modules\/\.bin|\bsrc\/[\w./-]+\.ts/);
      }
    }
  });

  it('migrate.sh runs the bundled migration', () => {
    expect(migrateSh()).toMatch(/run --rm --no-deps api node dist\/migrate\.mjs/);
  });

  it('migrate.sh never calls up on db', () => {
    expect(migrateSh().split('\n').filter(l => !l.trim().startsWith('#') && /\bup\b/.test(l))).toEqual([]);
  });

  it('docs name only bundled scripts for the api image', () => {
    for (const f of ['docs/deploy.md', 'docs/account-operations.md']) {
      for (const m of readFileSync(f, 'utf8').matchAll(/node dist\/([\w-]+)\.mjs/g)) expect(entries, f).toContain(m[1]);
    }
  });
});
