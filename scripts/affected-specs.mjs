#!/usr/bin/env node
// Finds the spec files a change makes stale and, with --run, runs them in full. Rules and limits: affected-specs-lib.mjs.
// Usage: node scripts/affected-specs.mjs [--base REF] [--run] [--json] [files...]
//   files   the changed files (rota passes them as `{files}`); none given: the diff to the merge base with REF (default origin/main) plus uncommitted and new files
//   --json  the selection as JSON instead of one path per line
//   --run   run each selected suite's files in one Playwright run, with the suite's own build and config; exit 1 when a suite fails
// A manual spec (MANUAL_SPECS) whose variable is unset is never run or listed as selected: stderr and the summary say NOT RUN, the exit code ignores it.
// Without --run: one spec path per line, grouped by suite (a blank line between suites), the reasons on stderr.
import { spawn, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GATE_STEPS, gateGroups, parseStepLog, portPlan } from './gate-lib.mjs';
import { SUITES, SUITE_DIRS, bySuite, manualLines, reasonLines, selectSpecs, shellQuote } from './affected-specs-lib.mjs';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const valued = new Set(['--base']);
const positional = args.filter((a, i) => !a.startsWith('--') && !valued.has(args[i - 1]));
const baseIndex = args.indexOf('--base');
const base = baseIndex >= 0 && args[baseIndex + 1] ? args[baseIndex + 1] : 'origin/main';

const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const lines = text => text.split('\n').filter(Boolean);

function changedFiles() {
  if (positional.length > 0) return positional;
  const mergeBase = git('merge-base', 'HEAD', base).trim();
  return [...new Set([...lines(git('diff', '--no-renames', '--name-only', mergeBase)), ...lines(git('ls-files', '--others', '--exclude-standard'))])];
}

function diffOf(changed) {
  if (changed.length === 0) return '';
  const mergeBase = git('merge-base', 'HEAD', base).trim();
  return git('diff', '--no-renames', '-U0', mergeBase, '--', ...changed);
}

function readSpecs() {
  const specs = [];
  for (const suite of SUITES) {
    const dir = SUITE_DIRS[suite];
    for (const rel of readdirSync(`${root}/${dir}`, { recursive: true })) {
      const path = `${dir}/${String(rel).replaceAll('\\', '/')}`;
      if (path.endsWith('.spec.ts') && !path.includes('node_modules')) specs.push({ path, text: readFileSync(`${root}/${path}`, 'utf8') });
    }
  }
  return specs;
}

let result;
try {
  const changed = changedFiles();
  result = selectSpecs({ changed, diff: diffOf(changed), specs: readSpecs(), env: process.env });
} catch (error) {
  console.error(`affected-specs: ${String(error.message).split('\n')[0]}`);
  process.exit(2);
}
const groups = bySuite(result.selected);
if (result.dropped > 0) console.error(`affected-specs: warning: ${result.dropped} more spec file(s) name a changed token; only the 15 with the most hits are selected`);

if (flag('--json')) {
  console.log(JSON.stringify({ suites: groups, selected: result.selected, manual: result.manual, dropped: result.dropped }, null, 2));
} else {
  groups.forEach((g, i) => { if (i > 0) console.log(''); for (const f of g.files) console.log(f); });
  for (const line of reasonLines(result.selected)) console.error(line);
}
const notRun = manualLines(result.manual);
for (const line of notRun) console.error(`affected-specs: ${line}`);
if (!flag('--run') || groups.length === 0) process.exit(0);

// ---- --run: the gate's own groups for the selected suites (builds once, the suite's script and config), the files appended. ----
const scripts = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).scripts;
const script = name => { if (!scripts[name]) throw new Error(`package.json has no script "${name}"`); return scripts[name]; };
const stepNamed = name => GATE_STEPS.find(s => s.name === name);
const suites = groups.map(g => g.suite);
const explicit = process.env.PORT !== undefined || process.env.ROTA_PORT_BASE !== undefined;
const needsBuilds = suites.some(s => stepNamed(s)?.builds);
// The gate's shared builds are groups of their own; a run of ui-library or accounts alone needs none.
const plan = gateGroups(suites, script, explicit ? portPlan(process.env) : null).filter(g => needsBuilds || !g.name.startsWith('build-'));
const filesOf = Object.fromEntries(groups.map(g => [g.suite, g.files]));
const env = { ...process.env, PATH: `${root}/node_modules/.bin:${process.env.PATH}` };
const fmt = ms => `${Math.floor(ms / 60000)}m${String(Math.round(ms / 1000) % 60).padStart(2, '0')}s`;

function runCommand(command, extraEnv) {
  return new Promise(resolve => {
    let log = '';
    const child = spawn(command, { cwd: root, shell: true, env: { ...env, ...extraEnv } });
    for (const [stream, out] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) stream.on('data', d => { log += d; out.write(d); });
    child.on('close', code => resolve({ code, log }));
  });
}

const summary = [];
let failed = false;
const started = Date.now();
for (const group of plan) {
  const suite = stepNamed(group.name) ? group.name : null;
  // The suite's step also lists `check:ui-library` (a static check, run by the small tier itself): not a build, not a test run.
  const commands = group.commands.filter(c => c !== 'pnpm check:ui-library');
  if (suite) commands[commands.length - 1] += ` ${filesOf[suite].map(shellQuote).join(' ')}`;
  const t0 = Date.now();
  let log = '', code = 0;
  for (const command of commands) {
    console.error(`affected-specs: $ ${command}`);
    ({ code, log } = await runCommand(command, group.env));
    if (code !== 0) break;
  }
  if (!suite) { if (code !== 0) { failed = true; summary.push(`${group.name}: build FAILED`); break; } continue; }
  const counts = parseStepLog(log, code).counts;
  const text = counts ? `${counts.passed} passed, ${counts.failed} failed${counts.flaky ? `, ${counts.flaky} flaky` : ''}${counts.skipped ? `, ${counts.skipped} skipped` : ''}` : 'no test count';
  summary.push(`${suite}: ${code === 0 ? 'ok' : 'FAILED'}, ${filesOf[suite].length} spec file(s), ${text}, ${fmt(Date.now() - t0)}`);
  if (code !== 0) failed = true;
}
console.error(`\naffected-specs: summary (${fmt(Date.now() - started)})`);
for (const line of [...summary, ...notRun]) console.error(`  ${line}`);
process.exit(failed ? 1 : 0);
