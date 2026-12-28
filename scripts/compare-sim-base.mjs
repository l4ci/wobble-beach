// node scripts/compare-sim-base.mjs [base] [matches]: plays the same seeded two-player matches with the sim of `base` (default origin/main) and
// with the working tree and compares every checksum, every event and every final state. Exit 1 when they differ.
// For a change that must leave two-player matches as they are (#3000).
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'vite';

const PARTS = 4, ENTRY = 'compare-sim-base.entry.ts';
const [base = 'origin/main', matches = '300'] = process.argv.slice(2);
const repo = fileURLToPath(new URL('..', import.meta.url)), work = mkdtempSync(join(tmpdir(), 'compare-sim-'));
const run = promisify(execFile);

async function bundle(root, name) {
  await build({
    configFile: false, root, logLevel: 'error',
    build: { ssr: join(root, 'scripts', ENTRY), outDir: join(work, name), minify: false, rollupOptions: { output: { entryFileNames: 'run.mjs' } } },
  });
  return join(work, name, 'run.mjs');
}
async function play(file, part) {
  const at = i => String(Math.round(Number(matches) * i / PARTS));
  return JSON.parse((await run(process.execPath, [file, at(part), at(part + 1)])).stdout);
}

try {
  const old = join(work, 'base');
  mkdirSync(join(old, 'scripts'), { recursive: true });
  execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['archive', base, 'src'], { cwd: repo, maxBuffer: 2 ** 30 }) });
  copyFileSync(join(repo, 'scripts', ENTRY), join(old, 'scripts', ENTRY));
  const files = [await bundle(old, 'out-base'), await bundle(repo, 'out-here')], parts = [...Array(PARTS).keys()];
  // One side after the other: at most PARTS processes at once.
  const [before, after] = [await Promise.all(parts.map(p => play(files[0], p))), await Promise.all(parts.map(p => play(files[1], p)))];
  const show = rows => `${rows.reduce((n, r) => n + r.ticks, 0)} ticks, ${rows.reduce((n, r) => n + r.finished, 0)} finished, hashes ${rows.map(r => r.hash).join(' ')}`;
  console.log(`${matches} matches\n${base}: ${show(before)}\nhere: ${show(after)}`);
  const same = show(before) === show(after);
  console.log(same ? 'same matches' : 'DIFFERENT matches');
  process.exitCode = same ? 0 : 1;
} finally { rmSync(work, { recursive: true, force: true }); }
