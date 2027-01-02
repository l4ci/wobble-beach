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
// visual last (`serialOrder`), so a short suite fails within minutes. A failed step stops no other one: every step whose needs passed
// runs, here and on the second machine, and the gate ends red. The summary and the history (`notRun`) name each step that did not run
// and why (`scheduleGate` in scripts/gate-lib.mjs).
// `--remote` runs a part of the browser tests on a second machine at the same time (docs/development.md, "A second machine"): scripts/gate-split.mjs says
// which tests, scripts/gate-remote.mjs runs them there. Steps the second machine does not finish run here. At the end every suite's tests are compared
// with its full list, and a test that ran on neither or on both machines makes the gate red.
// Usage: node scripts/gate.mjs [--changed [--base REF]] [--jobs N] [--serial] [--remote] [--plan]
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { cpus, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import { selectSteps, STEPS, GATE_STEPS, gateGroups, portPlan, serialOrder, scheduleGate, summaryLines, historyRecord, parseDrift, driftSummaryLines } from './gate-lib.mjs';
import { changedFiles } from './affected-specs-files.mjs';
import { keepFolder } from './gate-keep.mjs';
import { listTests, loadSettings, settingsPath, startRemote } from './gate-remote.mjs';
import { coverageProblems, parseRecord, remoteJob, splitTests, testListText, twoMachineGroups } from './gate-split.mjs';
import { appendHistory, gitIdentity, historyPath } from './gate-history-file.mjs';

const gateStarted = Date.now();

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const identity = gitIdentity(root); // before anything runs: the commit this gate speaks for
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = (name, fallback) => { const i = args.indexOf(name); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const scripts = JSON.parse(readFileSync(`${root}/package.json`, 'utf8')).scripts;
const script = name => { if (!scripts[name]) throw new Error(`package.json has no script "${name}"`); return scripts[name]; };

/** Steps to run: all, or the ones the changed paths need. Any trouble reading git means all. */
function chooseSteps() {
  if (!flag('--changed')) return { steps: [...STEPS], reason: 'full gate' };
  try {
    const files = changedFiles(root, option('--base', 'origin/main'));
    return { ...selectSteps(files), files };
  } catch (error) {
    return { steps: [...STEPS], reason: `git failed (${String(error.message).split('\n')[0]}): full gate` };
  }
}

const { steps, reason, files } = chooseSteps();
const jobs = flag('--serial') ? 1 : Math.max(1, Number(option('--jobs', '2')) || 2);
const ports = jobs > 1 ? portPlan(process.env) : null;
// Parallel runs need their own ports. Without room for them, run one step at a time on the suites' defaults.
const concurrency = ports ? jobs : 1;

/** Groups run their commands in order; `scheduleGate` says when each one starts. The steps are defined in GATE_STEPS (gate-lib.mjs). */
let groups = gateGroups(steps, script, ports);

const logDir = `${root}/tests/visual/__out__/gate`;
const splitDir = `${logDir}/split`;
const splitFiles = name => ({ list: `${splitDir}/${name}.list`, record: `${splitDir}/${name}.jsonl` });

/** `--remote`: splits the suites that have a remote lane and writes their lists. Without usable settings the gate stays on this machine and says why. */
async function splitGate() {
  const { settings, reason: missing } = loadSettings(settingsPath());
  if (missing) return { missing };
  rmSync(splitDir, { recursive: true, force: true });
  mkdirSync(splitDir, { recursive: true });
  const suites = groups.filter(g => GATE_STEPS.some(s => s.remote && s.name === g.name));
  const parts = {}, full = {};
  await Promise.all(suites.map(async g => {
    full[g.name] = await listTests(root, g.commands.at(-1), `${splitDir}/${g.name}-full.jsonl`);
    parts[g.name] = splitTests(g.name, full[g.name]);
  }));
  const split = twoMachineGroups(groups, parts, splitFiles);
  for (const g of split.filter(g => g.suite)) writeFileSync(g.env.WB_TEST_LIST, testListText(parts[g.suite][g.away ? 'remote' : 'local']));
  return { settings, full: Object.fromEntries(suites.map(g => [g.name, full[g.name]])), parts, split };
}
const two = flag('--remote') ? await splitGate().catch(error => { console.error(`gate: --remote: ${error.message}`); process.exit(2); }) : null;
if (two?.missing) console.log(`gate: --remote: all steps run on this machine (${two.missing})`);
const machine = two?.settings?.name;
if (two?.split) groups = two.split;

// The order steps start in: shortest first when one runs at a time, else as declared.
const order = concurrency === 1 ? serialOrder(groups) : groups;

console.log(`gate: ${reason}`);
console.log(`gate: steps ${steps.join(', ')}; ${concurrency} at a time${concurrency === 1 ? ', shortest first' : ''}${ports ? `; ports from ${ports.base}` : ''}`);
for (const g of order) console.log(`  ${g.name}${g.away ? ` [on ${machine}, ${two.parts[g.suite].remote.length} tests]` : ''}${g.needs.length + g.after.length ? ` (after ${[...g.needs, ...g.after].join(', ')})` : ''}: ${g.commands.join('  &&  ')}${Object.keys(g.env).length ? `   [${Object.entries(g.env).map(([k, v]) => `${k}=${v}`).join(' ')}]` : ''}`);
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

mkdirSync(logDir, { recursive: true });
// A gate keeps its browser workers for its whole life, also between steps, so worker runs cannot take them (#2754).
const { reserveForTrain } = await import('../tests/support/browser-slots.ts'); // only runs that start suites load it
const reservation = await reserveForTrain(process.env, root, true);
const env = { ...process.env, ...reservation, PATH: `${root}/node_modules/.bin:${process.env.PATH}` };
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
const report = result => {
  done.set(result.group.name, result);
  console.log(`${result.ok ? '+' : 'x'} ${result.group.name} ${result.ok ? 'passed' : `FAILED (${result.failed})`} in ${fmt(result.ms)}${result.machine ? ` on ${result.machine}` : ''}`);
  if (!result.ok) failed = true;
};

/** The steps on the second machine, by name. One that comes back `lost` turns into a step of this machine. */
const away = new Map();
const wentAway = groups.filter(g => g.away);
const far = wentAway.length ? startRemote({
  settings: two.settings, root, job: remoteJob(groups, two.parts, two.settings.port),
  onEvent: event => {
    if (event.ready) console.log(`> ${machine} has tree ${event.ready}`);
    if (event.started) console.log(`> ${event.started} started on ${machine}`);
    if (event.log) console.log(`gate: last lines from ${machine}\n${event.log.split('\n').slice(-20).join('\n')}`);
  },
}) : null;
for (const g of wentAway) {
  away.set(g.name, far.steps.get(g.name).then(result => {
    away.delete(g.name);
    if (result.lost) {
      g.away = false;
      if (result.log) writeFileSync(`${logDir}/${g.name}-${machine}.log`, result.log);
      g.lost = `${machine}: ${result.lost}`;
      const blocked = scheduleGate({ groups: order, results: done, running, concurrency }).notRun.has(g.name);
      console.log(`! ${g.name} did not finish on ${machine}: ${result.lost}${blocked ? '' : '; it runs on this machine'}`);
      return;
    }
    const logPath = `${logDir}/${g.name}.log`;
    writeFileSync(logPath, result.log);
    writeFileSync(g.env.WB_RAN_TESTS, result.record);
    report({ group: g, ok: result.code === 0, code: result.code, ms: result.ms, logPath, failed: g.commands.at(-1), machine });
  }));
}
let next;
while (!(next = scheduleGate({ groups: order, results: done, running, concurrency })).finished) {
  for (const g of next.start) {
    running.set(g.name, runGroup(g).then(result => {
      running.delete(g.name);
      report(result);
    }));
  }
  await Promise.race([...running.values(), ...away.values()]);
}
const { notRun } = next;
await far?.ended;

// Every test of a split suite must have run once. A suite with a red or missing step is red already and has tests that did not run.
const uncovered = [];
if (two?.full) for (const [suite, full] of Object.entries(two.full)) {
  const own = groups.filter(g => g.suite === suite);
  if (own.every(g => done.get(g.name)?.ok)) uncovered.push(...coverageProblems(suite, full, own.map(g => ({
    ran: existsSync(g.env.WB_RAN_TESTS) ? parseRecord(readFileSync(g.env.WB_RAN_TESTS, 'utf8')).ran : [], away: Boolean(done.get(g.name).machine),
  }))));
}
// The second machine checks its tree itself; this one must also end with the tree the gate started with.
const endTree = two?.full ? gitIdentity(root).tree : identity.tree;
if (uncovered.length || endTree !== identity.tree) failed = true;

console.log('\ngate summary');
if (two?.full) console.log(`  tree ${identity.tree}${[...done.values()].some(r => r.machine) ? ' on both machines' : ''}`);
for (const g of groups) {
  const r = done.get(g.name);
  if (!r) { console.log(`  ${g.name}: not run (${notRun.get(g.name)})`); continue; }
  console.log(`  ${g.name}: ${r.ok ? 'passed' : 'FAILED'} in ${fmt(r.ms)}${two?.full ? ` on ${r.machine ?? 'this machine'}` : ''}`);
  for (const line of summaryLines(readFileSync(r.logPath, 'utf8'))) console.log(`      ${line}`);
}
if (two?.full) {
  if (endTree !== identity.tree) console.log(`\ngate: FAILED: the tree of this checkout changed during the run, now ${endTree}`);
  if (uncovered.length) console.log(`\ngate: FAILED: not every test ran once (${uncovered.length})\n${uncovered.slice(0, 40).map(line => `  ${line}`).join('\n')}`);
  else if (!failed) console.log(`  every test ran once: ${Object.entries(two.full).map(([suite, full]) => `${suite} ${full.length}`).join(', ')}`);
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
  const record = historyRecord({
    time: new Date().toISOString(), ...identity, steps, notRun, wallMs: Date.now() - gateStarted, changed: flag('--changed'), jobs: concurrency,
    load1: loadavg()[0], cpus: cpus().length,
    groups: groups.filter(g => done.has(g.name)).map(g => { const r = done.get(g.name); return { name: g.name, ok: r.ok, code: r.code, ms: r.ms, machine: r.machine, log: readFileSync(r.logPath, 'utf8') }; }),
  });
  const warning = appendHistory(file, { ...record, ok: record.ok && !failed }); // the checks after the steps count too
  console.log(warning ?? `gate: history appended to ${file}`);
} catch (error) { console.log(`gate: could not write the history (${error.message})`); }
process.exit(failed || notRun.size ? 1 : 0);
