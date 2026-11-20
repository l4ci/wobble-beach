// A language path missing from a Caddyfile path list must fail language-entries.mjs (#1227 AC-3).
// Each mutation damages a copy of deploy/Caddyfile and expects the entry test to exit non-zero for the right reason.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LANGS } from '../../packages/shared/src/languages.ts';

const lang = LANGS[LANGS.length - 1];
const original = readFileSync('deploy/Caddyfile', 'utf8');
const mutations = [
  { name: `${lang} missing from the @index list`, expect: /expected: 'no-cache'/,
    edit: text => text.replace(/^(\t@index path .*)$/m, line => line.replace(` /${lang}/index.html`, '').replace(` /${lang}/`, '')) },
  { name: `${lang} missing from the @preview list`, expect: /regular expression \/preview routing probe\//,
    edit: text => text.replace(/^(\t\tpath \/ .*)$/m, line => line.replace(` /${lang}/`, '')) },
];
const dir = mkdtempSync(join(tmpdir(), 'wobble-caddyfile-'));
try {
  for (const mutation of mutations) {
    const damaged = mutation.edit(original);
    assert.notEqual(damaged, original, `${mutation.name}: the mutation changed nothing, update this script`);
    const file = join(dir, 'Caddyfile');
    writeFileSync(file, damaged);
    const run = spawnSync(process.execPath, ['tests/deploy/language-entries.mjs'], { env: { ...process.env, CADDYFILE: file }, encoding: 'utf8' });
    assert.notEqual(run.status, 0, `${mutation.name}: the entry test still passed`);
    assert.match(run.stderr, mutation.expect, `${mutation.name}: failed, but not on the language path:\n${run.stderr}`);
    console.log(`PASS ${mutation.name}: entry test fails`);
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
