#!/usr/bin/env node
// The merge gate in one command. It runs the same package scripts as before (`check`, `test:visual`,
// `test:engines`) plus the suites that had no gate step (`check:ui-library`, `test:ui-library`,
// `test:accounts`, `test:assets`, `test:deploy`), with three changes:
//   - `dist` and `dist-cloud` are built once, with the test hook (`pnpm build:test` / `pnpm build:cloud:test`); the chains drop their own builds,
//     except the hook-free production build of `check`, which writes to its own folder (`PRODUCTION_BUILD_DIR`) so `dist` stays untouched.
//   - independent steps run side by side (default two at a time, `--jobs N`), each on its own ports and
//     build directory. Nothing serves a directory while another step rebuilds it.
//   - `--changed` runs only the steps the changed paths can affect (scripts/gate-lib.mjs); any unknown
//     path runs everything.
// After every run, green or red, one JSON line goes to the gate history (scripts/gate-history-file.mjs: `<rota git tmp-dir>/gate-history.jsonl`,
// else tests/visual/__out__/gate-history.jsonl; `WB_GATE_HISTORY` overrides): HEAD, steps, per step exit code, seconds, test counts and the failed
// test ids parsed from the step logs, the drifted pixel compares (`DRIFT` lines of the visual log), wall time, `--changed`/`--jobs`, load. The scratch tree and its logs are gone after a merge run; the history
// stays. Read it with `pnpm gate:history`. A failing history write only prints a warning.
// One step at a time (`--serial`, or no room for the parallel ports), the steps run shortest first as far as their needs allow,
// visual last (`serialOrder`), so a short suite fails within minutes. A failed step stops the start of further steps either way.
// Usage: node scripts/gate.mjs [--changed [--base REF]] [--jobs N] [--serial] [--plan]
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, mkdirSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { cpus, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import { selectSteps, STEPS, withoutSharedBuilds, withIsolatedProductionBuild, portPlan, serialOrder, summaryLines, historyRecord, parseDrift, driftSummaryLines } from './gate-lib.mjs';
import { keepFolder } from './gate-keep.mjs';
import { appendHistory, gitIdentity, historyPath } from './gate-history-file.mjs';

const gateStarted = Date.now();

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const scripts = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).scripts;
const script = name => { if (!scripts[name]) throw new Error(`package.json has no script "${name}"`); return scripts[name]; };

function git(...a) { return execFileSync('git', a, { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean); }

/** Steps to run: all, or the ones the changed paths need. Any trouble reading git means all. */
function chooseSteps() {
  if (!flag('--changed')) return { steps: [...STEPS], reason: 'full gate' };
  try {
    const base = option('--base', 'origin/main');
    const [mergeBase] = git('merge-base', 'HEAD', base);
    const files = [...new Set([...git('diff', '--name-only', mergeBase), ...git('ls-files', '--others', '--exclude-standard')])];
    return { ...selectSteps(files), files };
  } catch (error) {
    return { steps: [...STEPS], reason: `git failed (${String(error.message).split('\n')[0]}): full gate` };
  }
}

const { steps, reason, files } = chooseSteps();
const has = step => steps.includes(step);
const jobs = flag('--serial') ? 1 : Math.max(1, Number(option('--jobs', '2')) || 2);
const ports = jobs > 1 ? portPlan(process.env) : null;
// Parallel runs need their own ports. Without room for them, run one step at a time on the suites' defaults.
const concurrency = ports ? jobs : 1;

/** Groups run their commands in order; a group starts when its dependencies have passed. */
const groups = [];
const add = (name, commands, needs = [], step = name) => { if (has(step) || step === 'build') groups.push({ name, step, commands, needs, env: ports && ports.steps[step] || {} }); };
add('build-dist', ['pnpm build:test'], [], 'build');
if (has('visual') || has('engines')) add('build-cloud', ['pnpm build:cloud:test'], [], 'build');
const builds = groups.map(g => g.name);
add('visual', withoutSharedBuilds(script('test:visual')), builds, 'visual');
add('engines', withoutSharedBuilds(script('test:engines')), builds, 'engines');
add('check', withIsolatedProductionBuild(script('check')), [], 'check');
for (const name of ['check:ui-library', 'test:ui-library', 'test:accounts', 'test:assets', 'test:deploy']) script(name);   // fail early when a script is gone
add('ui-library', ['pnpm check:ui-library', 'pnpm test:ui-library'], [], 'ui-library');
add('accounts', ['pnpm test:accounts'], [], 'accounts');
add('assets', ['pnpm test:assets'], [], 'assets');
// Serves the shared `dist` through the real Caddyfile. It reuses the accounts port (one port, no API port: the upstream probe takes any free one), so it waits for that step.
add('deploy', ['pnpm test:deploy'], ['build-dist', ...(has('accounts') ? ['accounts'] : [])], 'deploy');
const deployGroup = groups.find(g => g.name === 'deploy');
if (deployGroup && ports) deployGroup.env = ports.steps.accounts;

// The order steps start in: shortest first when one runs at a time, else as declared.
const order = concurrency === 1 ? serialOrder(groups) : groups;

console.log(`gate: ${reason}`);
console.log(`gate: steps ${steps.join(', ')}; ${concurrency} at a time${concurrency === 1 ? ', shortest first' : ''}${ports ? `; ports from ${ports.base}` : ''}`);
for (const g of order) console.log(`  ${g.name}${g.needs.length ? ` (after ${g.needs.join(', ')})` : ''}: ${g.commands.join('  &&  ')}${Object.keys(g.env).length ? `   [${Object.entries(g.env).map(([k, v]) => `${k}=${v}`).join(' ')}]` : ''}`);
if (flag('--plan')) process.exit(0);

const busy = port => new Promise(resolve => {
  const socket = connect({ port, host: '127.0.0.1' });
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
if (ports) {
  const taken = [];
  for (const port of ports.ports) if (await busy(port)) taken.push(port);
  if (taken.length) { console.error(`gate: port(s) ${taken.join(', ')} already in use; wait for the other run or set PORT to a free block of ${ports.ports.length}`); process.exit(2); }
}

const logDir = `${root}/tests/visual/__out__/gate`;
mkdirSync(logDir, { recursive: true });
const env = { ...process.env, PATH: `${root}/node_modules/.bin:${process.env.PATH}` };
const fmt = ms => `${Math.floor(ms / 60000)}m${String(Math.round(ms / 1000) % 60).padStart(2, '0')}s`;

function runGroup(group) {
  const started = Date.now();
  const logPath = `${logDir}/${group.name}.log`;
  const log = createWriteStream(logPath);
  console.log(`> ${group.name} started`);
  return new Promise(resolve => {
    const next = i => {
      if (i === group.commands.length) { log.end(); resolve({ group, ok: true, ms: Date.now() - started, logPath }); return; }
      log.write(`\n$ ${group.commands[i]}\n`);
      const child = spawn(group.commands[i], { cwd: root, shell: true, env: { ...env, ...group.env } });
      child.stdout.pipe(log, { end: false });
      child.stderr.pipe(log, { end: false });
      child.on('close', code => {
        if (code === 0) next(i + 1);
        else { log.write(`\nexit ${code}\n`); log.end(); resolve({ group, ok: false, code, ms: Date.now() - started, logPath, failed: group.commands[i] }); }
      });
    };
    next(0);
  });
}

const done = new Map();
const running = new Map();
let failed = false;
const ready = g => !done.has(g.name) && !running.has(g.name) && g.needs.every(n => done.get(n)?.ok);
while (done.size < groups.length) {
  while (!failed && running.size < concurrency) {
    const g = order.find(ready);
    if (!g) break;
    running.set(g.name, runGroup(g).then(result => {
      running.delete(g.name);
      done.set(g.name, result);
      console.log(`${result.ok ? '+' : 'x'} ${g.name} ${result.ok ? 'passed' : `FAILED (${result.failed})`} in ${fmt(result.ms)}`);
      if (!result.ok) failed = true;
    }));
  }
  if (!running.size) break;
  await Promise.race(running.values());
}

console.log('\ngate summary');
for (const g of groups) {
  const r = done.get(g.name);
  if (!r) { console.log(`  ${g.name}: not run`); continue; }
  console.log(`  ${g.name}: ${r.ok ? 'passed' : 'FAILED'} in ${fmt(r.ms)}`);
  for (const line of summaryLines(readFileSync(r.logPath, 'utf8'))) console.log(`      ${line}`);
}
// Drift never changes the exit code; it only has to stay visible until the round-end renewal.
const drift = parseDrift([...done.values()].map(r => readFileSync(r.logPath, 'utf8')).join('\n'));
if (drift.length) console.log('');
for (const line of driftSummaryLines(drift)) console.log(line);
for (const r of done.values()) {
  if (r.ok) continue;
  const tail = readFileSync(r.logPath, 'utf8').split('\n').slice(-60).join('\n');
  console.log(`\n--- ${r.group.name} (${r.failed}), last lines of ${r.logPath}\n${tail}`);
}
if (failed) {
  // #1218: the step logs exist only in this tree. Playwright's own output is kept by tests/support/keep-failure-reporter.ts.
  try { console.log(`\ngate: kept the step logs in ${keepFolder({ srcs: [logDir], name: 'gate-logs' })}`); }
  catch (error) { console.log(`\ngate: could not keep the step logs: ${error.message}`); }
}
try {
  const file = historyPath(root);
  const warning = appendHistory(file, historyRecord({
    time: new Date().toISOString(), ...gitIdentity(root), steps, wallMs: Date.now() - gateStarted, changed: flag('--changed'), jobs: concurrency,
    load1: loadavg()[0], cpus: cpus().length,
    groups: groups.filter(g => done.has(g.name)).map(g => { const r = done.get(g.name); return { name: g.name, ok: r.ok, code: r.code, ms: r.ms, log: readFileSync(r.logPath, 'utf8') }; }),
  }));
  console.log(warning ?? `gate: history appended to ${file}`);
} catch (error) { console.log(`gate: could not write the history (${error.message})`); }
process.exit(failed || done.size < groups.length ? 1 : 0);
