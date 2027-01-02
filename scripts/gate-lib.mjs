// Pure helpers of the gate runner (scripts/gate.mjs): step selection by changed path, script chain
// expansion and the port plan. No I/O here, so tests/unit/scripts/gate-lib.test.ts can cover them.

import { matchesGlob } from 'node:path';

/**
 * Every gate step, in the order a parallel gate starts them after the shared builds. Adding or renaming a step is an edit
 * here (and a path rule in RULES if paths should select it): STEPS, BROWSER, PORT_BLOCKS, PORT_SPAN, TYPICAL_SECONDS,
 * the gate's groups (`gateGroups`) and gate-keep.mjs's KEEP_NAMES derive from this table.
 *   scripts  the package scripts the step runs, in order
 *   chain    how a script becomes commands: 'shared' its chain without the shared builds, 'production' the same with
 *            the isolated production build kept; absent: `pnpm <script>`
 *   always   runs in every gate, a `--changed` one too
 *   browser  a Playwright suite; its config keeps a failed run's output under the step name (gate-keep.mjs)
 *   builds   needs the shared builds `dist` and `dist-cloud`; `build-cloud` runs only for these steps
 *   needs    groups that must pass first; `after`: steps that must only be over first, passed or not, when they are in the run
 *   ports    width of its port block in a parallel gate; `portEnv` gets the first port (default PORT)
 *   portsOf  runs on another step's ports instead
 *   seconds  typical seconds (TYPICAL_SECONDS)
 *   remote   its place on the second machine of `--remote` (gate-split.mjs): lanes run side by side, the steps of a lane one after
 *            the other in table order, with `workers` parallel tests
 */
export const GATE_STEPS = [
  { name: 'visual', scripts: ['test:visual'], chain: 'shared', browser: true, builds: true, ports: 5, seconds: 1309, remote: { lane: 0, workers: 4 } },
  { name: 'engines', scripts: ['test:engines'], chain: 'shared', browser: true, builds: true, ports: 5, seconds: 266, remote: { lane: 1, workers: 2 } },
  { name: 'check', scripts: ['check'], chain: 'production', always: true, seconds: 190 },
  { name: 'ui-library', scripts: ['check:ui-library', 'test:ui-library'], browser: true, ports: 5, seconds: 391, remote: { lane: 0, workers: 3 } },
  { name: 'accounts', scripts: ['test:accounts'], browser: true, ports: 1, seconds: 261, remote: { lane: 1, workers: 1 } },
  // One port per asset test file: the width is ASSET_SLOTS.length (tests/assets/asset-port.mjs), checked by gate-lib.test.ts.
  { name: 'assets', scripts: ['test:assets'], ports: 12, portEnv: 'ROTA_PORT_BASE', seconds: 9 },
  // Serves the shared `dist` through the real Caddyfile. It reuses the accounts port (one port, no API port: the upstream probe takes any free one), so it waits for that step.
  { name: 'deploy', scripts: ['test:deploy'], needs: ['build-dist'], after: ['accounts'], portsOf: 'accounts', seconds: 27 },
];

/** Every step the gate knows, the ones that always run first. */
export const STEPS = [...GATE_STEPS.filter(s => s.always), ...GATE_STEPS.filter(s => !s.always)].map(s => s.name);

/** The Playwright steps. */
export const BROWSER = GATE_STEPS.filter(s => s.browser).map(s => s.name);

/**
 * Path rules, first match wins. A changed file that matches no rule selects every step, so a new
 * directory or an unforeseen file type always gets the full gate. Rules only narrow when the
 * whole changed set is known and harmless for the skipped steps.
 *
 * A rule that sends files to `engines` or `visual` is risky for rota's small tier (which runs no
 * browser suite): rota's `change.riskyPaths` must cover its files, checked by `smallTierGaps`.
 * `small` states why a rule's browser steps may wait for the full gate on `main` instead.
 */
export const RULES = [
  // Text only: nothing in a browser reads it. `check` still runs gen:docs --check.
  { name: 'docs', test: p => /^docs\//.test(p) || /^[^/]+\.md$/.test(p) || /^\.rota\//.test(p) || p === 'LICENSE', steps: [] },
  // The server package. test:accounts runs the real server code with the memory store.
  // Its source also runs in the engine harness (tests/engines/signaling.ts builds the app, match-chain reads the digest).
  { name: 'server-src', test: p => /^packages\/server\/src\//.test(p), steps: ['accounts', 'engines'] },
  { name: 'server', test: p => /^packages\/server\//.test(p), steps: ['accounts'] },
  // The deployment files and the language entries: test:deploy runs the real Caddyfile over the built bytes, one entry per language of the registry.
  { name: 'deploy', test: p => /^deploy\//.test(p) || /^tests\/deploy\//.test(p) || p === 'packages/shared/src/languages.ts' || /^build\/(language-entries|seo-files)/.test(p), steps: ['accounts', 'deploy'] },
  // Unit tests and their fixtures run in `check`.
  { name: 'unit-tests', test: p => /^tests\/(unit|fixtures)\//.test(p), steps: [] },
  // The engine harness alone.
  { name: 'engines', test: p => /^tests\/engines\//.test(p), steps: ['engines'], small: 'the harness itself: a broken spec fails loudly at the first full gate, it changes no shipped code' },
  // The catalog of screens.
  { name: 'ui-library', test: p => /^(tools|tests)\/ui-library\//.test(p), steps: ['ui-library'] },
  // Asset scripts and the asset tests. The part images themselves are rendered in the visual job.
  { name: 'assets', test: p => /^tests\/assets\//.test(p) || /^scripts\/(asset-|check-body-parts|check-head-shapes|item-image-paths)/.test(p), steps: ['assets'] },
  // The simulation and the network code move pixels too (frozen clock, online specs in the visual job), so they run engines and visual.
  { name: 'sim', test: p => /^src\/(sim|net)\//.test(p), steps: ['engines', 'visual'] },
  // The match loop: same steps, but the small tier covers it (the engine harness runs through affected-specs.mjs, see PATH_RULES there).
  { name: 'game', test: p => /^src\/game\//.test(p), steps: ['engines', 'visual'], small: 'the small tier runs the engine harness for it through scripts/affected-specs.mjs; visual waits for the full gate on main' },
  // Everything a player sees, and the specs that drive it.
  // The language catalogue (src/i18n) and the page shell also shape the language entries, so the deploy step runs with them.
  { name: 'ui', test: p => /^src\/(render|ui|fx|audio|input|app|i18n|styles|config|data|storage|tournament|profile)\//.test(p) || p === 'src/main.ts' || p === 'index.html' || /^public\//.test(p) || /^tests\/(visual|accounts)\//.test(p), steps: [...BROWSER, 'deploy'], small: 'the small-tier trial accepts the pixel risk of player-facing code (AGENTS.md, Verification)' },
  // No spec imports these, so affected-specs.mjs selects nothing for them. Every step still runs, as for an unknown path; the rule only says why the small tier may skip the browser.
  { name: 'tools', test: p => /^(scripts|tests\/turn-local|tests\/types)\//.test(p) || p === 'src/env.d.ts', steps: [...STEPS], small: 'no browser page loads them: `pnpm check` type-checks, runs or unit-tests what a merge needs' },
  { name: 'unit-support', test: p => /^tests\/support\/(dom-stub|email-samples|source-files)\.ts$/.test(p), steps: [...STEPS], small: 'only unit tests import them, and `pnpm check` runs those' },
  { name: 'suite-support', test: p => /^tests\/support\/(keep-failure-reporter\.ts|ran-tests-reporter\.mjs|linux-fonts\.ts|mute-audio\.js|browser-slots(-setup)?\.ts)$/.test(p), steps: [...STEPS], small: 'loaded by every suite through its config or server, not by import: they keep failure output, mute the sound and hold the machine-wide browser worker limit (both unit-tested in tests/unit/config/browser-slots.test.ts, which `pnpm check` runs), the full gate on main runs them' },
];

/**
 * Steps for a list of changed files (repo-relative, forward slashes).
 * Returns every step when the list is empty or any file matches no rule.
 */
export function selectSteps(files) {
  if (files.length === 0) return { steps: [...STEPS], reason: 'no changed files found: full gate' };
  const picked = new Set(GATE_STEPS.filter(s => s.always).map(s => s.name));
  const matched = new Set();
  for (const file of files) {
    const rule = RULES.find(r => r.test(file));
    if (!rule) return { steps: [...STEPS], reason: `unknown path ${file}: full gate` };
    matched.add(rule.name);
    for (const step of rule.steps) picked.add(step);
  }
  return { steps: STEPS.filter(s => picked.has(s)), reason: `paths match: ${[...matched].join(', ')}` };
}

/**
 * Files rota would class as small although a rule without `small` sends them to `engines` or
 * `visual`: no glob of `riskyGlobs` (rota's `change.riskyPaths`) matches them. Also the files no rule
 * matches that `smallGlobs` (`change.smallPaths`) lets in and for which `selects(file)` (the spec
 * selection of affected-specs) finds no spec. Empty when aligned.
 */
export function smallTierGaps(files, riskyGlobs, rules, { smallGlobs, selects }) {
  const within = (file, globs) => globs.some(glob => matchesGlob(file, glob));
  return files.filter(file => {
    if (within(file, riskyGlobs)) return false;
    const rule = rules.find(r => r.test(file));
    if (!rule) return within(file, smallGlobs) && !selects(file);
    return !rule.small && rule.steps.some(s => s === 'engines' || s === 'visual');
  });
}

/** Commands of a package script chain (`a && b`). Gate scripts only use `&&`, no quoting around it. */
export function chainOf(script) {
  return script.split(' && ').map(c => c.trim()).filter(Boolean);
}

/** The builds the gate runs once for the whole run (the `:test` ones carry the debug hook the suites load). Chains drop these commands. */
export const SHARED_BUILDS = ['pnpm build', 'pnpm build:cloud', 'pnpm build:test', 'pnpm build:cloud:test'];

/**
 * A script's commands without the shared builds. Fails safe: if the script has no shared build
 * to drop, nothing is dropped and the command list stays exactly the script.
 */
export function withoutSharedBuilds(script) {
  return chainOf(script).filter(c => !SHARED_BUILDS.includes(c));
}

/** Where the gate's hook-free production build goes: not `dist`, which the browser steps serve after `pnpm build:test`. Inside the ignored gate output folder. */
export const PRODUCTION_BUILD_DIR = 'tests/visual/__out__/gate/prod-dist';

/**
 * Like `withoutSharedBuilds`, but the plain production build (`pnpm build`, no debug hook) stays in the chain,
 * written to `PRODUCTION_BUILD_DIR` in the deployed form (`VITE_API_ORIGIN=/api`), followed by its size check without another build. The shared test builds are the ones the gate runs once; the production build
 * would otherwise never run in the gate and a hook leak or a production-only build error would pass.
 */
export function withIsolatedProductionBuild(script) {
  return chainOf(script)
    .filter(c => c === 'pnpm build' || !SHARED_BUILDS.includes(c))
    .flatMap(c => c === 'pnpm build' ? [
      `VITE_API_ORIGIN=/api pnpm build --outDir ${PRODUCTION_BUILD_DIR}`,
      `node scripts/check-size-budget.mjs --dist ${PRODUCTION_BUILD_DIR}`,
    ] : [c]);
}

/**
 * Typical seconds per gate group: medians of the green full gates in gate-history.jsonl, 2026-12-08 to 2026-12-11.
 * Only their order matters: a gate that runs one step at a time starts the short ones first (#2346).
 */
export const TYPICAL_SECONDS = { 'build-dist': 2, 'build-cloud': 2, ...Object.fromEntries(GATE_STEPS.map(s => [s.name, s.seconds])) };

/**
 * The order a gate running one step at a time starts its groups (each `{ name, needs, after }`): each time the group with the
 * shortest typical time whose needs and `after` groups are placed, ties in declared order. A failing short suite then shows within minutes,
 * not after the visual suite. A group without a typical time runs last.
 */
export function serialOrder(groups, seconds = TYPICAL_SECONDS) {
  const order = [], placed = new Set();
  const cost = g => seconds[g.name] ?? Number.POSITIVE_INFINITY;
  while (order.length < groups.length) {
    const ready = groups.filter(g => !placed.has(g.name) && [...g.needs, ...g.after].every(n => placed.has(n)));
    if (!ready.length) throw new Error(`gate: no order for ${groups.filter(g => !placed.has(g.name)).map(g => g.name).join(', ')}: a need is not a group`);
    const next = ready.reduce((best, g) => (cost(g) < cost(best) ? g : best));
    order.push(next); placed.add(next.name);
  }
  return order;
}

/**
 * What a gate does next. `groups` are in start order, each `{ name, needs, after, away, lost }`: `away` while the second
 * machine has it, `lost` says why it did not finish there. `results` maps a finished group's name to `{ ok }`, `running`
 * holds the names running here. Returns
 *   start     the groups to start now, at most `concurrency` with the running ones: their needs passed and their `after`
 *             groups are over. A red group stops nothing else.
 *   notRun    name to reason, for the groups that can no longer start: a need failed or does not run itself
 *   finished  nothing runs, here or on the second machine, and nothing is left to start
 */
export function scheduleGate({ groups, results, running, concurrency }) {
  const byName = new Map(groups.map(g => [g.name, g]));
  const notRun = new Map();
  const open = g => !results.has(g.name) && !running.has(g.name) && !g.away;
  const blocked = g => {
    if (!open(g)) return false;
    if (notRun.has(g.name)) return true;
    for (const need of g.needs) {
      const why = results.get(need)?.ok === false ? 'failed' : !byName.has(need) || blocked(byName.get(need)) ? 'did not run' : null;
      if (!why) continue;
      notRun.set(g.name, `needs ${need}, which ${why}${g.lost ? `; it did not finish on ${g.lost}` : ''}`);
      return true;
    }
    return false;
  };
  groups.forEach(blocked);
  const over = name => results.has(name) || notRun.has(name);
  const start = groups
    .filter(g => open(g) && !notRun.has(g.name) && g.needs.every(n => results.get(n)?.ok) && g.after.every(over))
    .slice(0, Math.max(0, concurrency - running.size));
  return { start, notRun, finished: !start.length && !running.size && !groups.some(g => g.away && !results.has(g.name)) };
}

/** Ports a gate run reserves when steps run side by side: [offset from the base port, width], consecutive in table order. */
export const PORT_BLOCKS = {};
let portOffset = 0;
for (const s of GATE_STEPS) if (s.ports) { PORT_BLOCKS[s.name] = [portOffset, s.ports]; portOffset += s.ports; }
export const PORT_SPAN = portOffset;

/**
 * Environment per step for parallel runs, plus every reserved port, or null when the ports do not
 * fit the allocated block (the caller then runs one step at a time with the suites' own defaults).
 */
export function portPlan(env) {
  const base = Number(env.PORT ?? env.ROTA_PORT_BASE ?? 4173);
  if (!Number.isInteger(base) || base < 1 || base + PORT_SPAN - 1 > 65535) return null;
  if (env.ROTA_PORT_BLOCK !== undefined && !(Number(env.ROTA_PORT_BLOCK) >= PORT_SPAN)) return null;
  const steps = {}, ports = [];
  for (const s of GATE_STEPS) {
    if (!s.ports) continue;
    const [offset, width] = PORT_BLOCKS[s.name];
    // The asset scripts read ROTA_PORT_BASE (and the ports after it); the others read PORT.
    steps[s.name] = { [s.portEnv ?? 'PORT']: String(base + offset) };
    for (let i = 0; i < width; i++) ports.push(base + offset + i);
  }
  return { base, steps, ports };
}

/** The shared builds, each a group of its own: `dist` always, `dist-cloud` only for steps that need it. */
const BUILD_GROUPS = [{ name: 'build-dist', commands: ['pnpm build:test'] }, { name: 'build-cloud', commands: ['pnpm build:cloud:test'] }];

/**
 * The groups a gate run starts (`{ name, commands, needs, after, env }`), in declared order: the shared builds, then one per
 * selected step in table order. `script(name)` returns a package script's text and throws when it is gone; every
 * script of the table is read, so a gone one fails before anything runs. `ports` is portPlan's result or null.
 */
export function gateGroups(steps, script, ports) {
  const has = name => steps.includes(name);
  const toCommands = {
    shared: name => withoutSharedBuilds(script(name)),
    production: name => withIsolatedProductionBuild(script(name)),
    plain: name => { script(name); return [`pnpm ${name}`]; },
  };
  const commandsOf = s => s.scripts.flatMap(toCommands[s.chain ?? 'plain']);
  const commands = new Map(GATE_STEPS.map(s => [s.name, commandsOf(s)]));
  const cloud = GATE_STEPS.some(s => s.builds && has(s.name));
  const groups = BUILD_GROUPS.filter(b => b.name === 'build-dist' || cloud).map(b => ({ ...b, needs: [], after: [], env: {} }));
  const builds = groups.map(g => g.name);
  for (const s of GATE_STEPS) {
    if (!has(s.name)) continue;
    const needs = s.builds ? builds : [...(s.needs ?? [])];
    groups.push({ name: s.name, commands: commands.get(s.name), needs, after: (s.after ?? []).filter(has), env: (ports && ports.steps[s.portsOf ?? s.name]) || {} });
  }
  return groups;
}

/** Last lines of a log that carry a test count, for the run summary. */
export function summaryLines(log) {
  const wanted = /^\s*(\d[\d,]* (passed|failed|skipped|flaky|did not run)|Tests +\d|Test Files +\d|ℹ (tests|pass|fail|skipped) \d|Total: \d)/;
  return log.split('\n').filter(l => wanted.test(l)).map(l => l.trim());
}

/**
 * Drifted pixel compares of a log: tests/visual/compare.spec.ts prints `DRIFT <scenario> @<project> ratio R cluster N at X,Y`
 * for a compare above the drift level (cluster above 2 pixels) that still passes. Colour codes and the list reporter's
 * indentation are ignored; a repeated scenario and project (a retry) counts once, the last line wins. Order of first appearance.
 */
export function parseDrift(log) {
  const found = new Map();
  for (const line of stripAnsi(log).split('\n')) {
    const m = /^\s*DRIFT (.+?) @(\S+) ratio (\d+(?:\.\d+)?) cluster (\d+) at (\d+),(\d+)\s*$/.exec(line);
    if (m) found.set(`${m[1]}@${m[2]}`, { scenario: m[1], project: m[2], ratio: Number(m[3]), cluster: Number(m[4]), x: Number(m[5]), y: Number(m[6]) });
  }
  return [...found.values()];
}

/** Gate summary text for drifted compares: a count line, then one line each, at most `cap`, then "and N more". Empty when there is none. */
export function driftSummaryLines(drift, cap = 20) {
  if (drift.length === 0) return [];
  const lines = [`drift: ${drift.length} compare${drift.length === 1 ? '' : 's'} above 2 pixels, passed (renew in the round-end batch)`];
  for (const d of drift.slice(0, cap)) lines.push(`  ${d.scenario} @${d.project}: cluster ${d.cluster} at ${d.x},${d.y}, ratio ${d.ratio.toFixed(6)}`);
  if (drift.length > cap) lines.push(`  and ${drift.length - cap} more`);
  return lines;
}

// ---- Gate history: which tests failed in a run (parsing of the step logs, one record per run, the reader's aggregation). ----

const ANSI = /\x1b\[[0-9;]*[A-Za-z]/g;
/** A log without colour codes. */
export function stripAnsi(text) {
  return text.replace(ANSI, '');
}

/** Playwright `[project] › file:line:col › title` (title may carry a trailing rule, `(retry #1)` or a duration) as `project › file:line › title`. */
function playwrightId(line) {
  const m = /^\s*(?:\d+\)\s+)?(?:\[([^\]]+)\] › )?(\S+?):(\d+):\d+ › (.*?)\s*$/.exec(line);
  if (!m) return null;
  const title = m[4].replace(/\s*─+\s*$/, '').replace(/\s*\((?:retry #\d+|\d+(?:\.\d+)?m?s)\)/g, '').trim();
  return `${m[1] ? `${m[1]} › ` : ''}${m[2]}:${m[3]} › ${title}`;
}

/** The command the gate was running when a step log ends in `exit N` (the gate writes `\n$ <command>\n` before each command). */
export function failedCommand(log) {
  const lines = stripAnsi(log).split('\n');
  if (!lines.some(l => /^exit [1-9]\d*$/.test(l))) return null;
  let found = null;
  lines.forEach((l, i) => { if (l.startsWith('$ ') && (i === 0 || lines[i - 1].trim() === '')) found = l.slice(2).trim(); });
  return found;
}

/**
 * What a step log says about its tests: counts (summed over every runner in the log, null when no runner printed any),
 * the failed test ids (Playwright `project › file:line › title`, Vitest and node:test `file > name`) and the flaky ones
 * (passed on retry). A failed step without an identified test gets `cmd: <command>` or `step failed, no test identified`.
 */
export function parseStepLog(rawLog, exitCode = 0) {
  const lines = stripAnsi(rawLog).split('\n');
  const failed = new Set(), flaky = new Set(), numbered = new Set();
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
  let counted = false;
  const add = (key, n) => { counts[key] += Number(n); counted = true; };
  let section = null, nodeFile = null, inNodeFailures = false;
  const nodeStack = [];
  for (const line of lines) {
    // Playwright: `N failed` / `N flaky` open a list of indented `[project] › ...` lines.
    const head = /^\s*(\d[\d,]*) (passed|failed|flaky|skipped)\b/.exec(line);
    if (head) {
      add(head[2], head[1].replace(/,/g, ''));
      section = head[2] === 'failed' ? failed : head[2] === 'flaky' ? flaky : null;
      continue;
    }
    if (section && /^\s+\S/.test(line) && / › /.test(line)) { const id = playwrightId(line); if (id) section.add(id); continue; }
    if (section && line.trim() !== '') section = null;
    if (/^\s+\d+\) .* › .*:\d+:\d+ › /.test(line)) { const id = playwrightId(line); if (id) numbered.add(id); }
    // Vitest. `|deploy| ` before the file is the project label, not part of the test's name.
    const vt = /^\s*FAIL\s+(?:\|[^|]+\|\s+)?(\S.*?)\s*$/.exec(line);
    if (vt) { failed.add(vt[1].replace(/\s*\[ .* \]$/, '').trim()); continue; }
    const vtCount = /^\s*Tests\s+(\d.*)$/.exec(line);
    if (vtCount) { for (const m of vtCount[1].matchAll(/(\d+) (failed|passed|skipped)/g)) add(m[2], m[1]); continue; }
    // node:test, spec reporter.
    const nodeCount = /^ℹ (pass|fail|skipped) (\d+)/.exec(line);
    if (nodeCount) { add({ pass: 'passed', fail: 'failed', skipped: 'skipped' }[nodeCount[1]], nodeCount[2]); continue; }
    if (/^✖ failing tests:/.test(line)) { inNodeFailures = true; continue; }
    if (inNodeFailures) {
      const at = /^test at (\S+?):\d+:\d+\s*$/.exec(line);
      if (at) { nodeFile = at[1]; nodeStack.length = 0; continue; }
      const bad = /^(\s*)✖ (.*?)(?: \(\d+(?:\.\d+)?ms\))?\s*$/.exec(line);
      if (bad) {
        nodeStack.length = Math.floor(bad[1].length / 2);
        nodeStack.push(bad[2]);
        failed.add(`${nodeFile ?? 'node:test'} > ${nodeStack.join(' > ')}`);
      }
      continue;
    }
    // node:test, TAP reporter.
    const tap = /^not ok \d+ - (.+?)\s*(?:# .*)?$/.exec(line);
    if (tap) failed.add(`node:test > ${tap[1]}`);
  }
  if (failed.size === 0) for (const id of numbered) if (!flaky.has(id)) failed.add(id);
  const failedTests = [...failed];
  if (exitCode !== 0 && failedTests.length === 0) {
    const cmd = failedCommand(rawLog);
    failedTests.push(cmd ? `cmd: ${cmd}` : 'step failed, no test identified');
  }
  return { counts: counted ? counts : null, failed: failedTests, flaky: [...flaky] };
}

/** One history line for a finished gate run. `groups` are `{ name, ok, code, ms, log, machine }`; `machine` only for a step that ran on the second machine; `notRun` maps the steps that did not run to the reason. Pure: the caller supplies the environment. */
export function historyRecord({ time, sha, tree, branch, steps, groups, notRun = new Map(), wallMs, changed, jobs, load1, cpus }) {
  const results = {};
  const drift = new Map();
  for (const g of groups) {
    for (const d of parseDrift(g.log)) drift.set(`${d.scenario}@${d.project}`, { scenario: d.scenario, project: d.project, cluster: d.cluster });
    const exit = g.ok ? 0 : g.code || 1;
    const parsed = parseStepLog(g.log, exit);
    results[g.name] = { exit, seconds: Math.round(g.ms / 100) / 10, counts: parsed.counts, failed: parsed.failed, flaky: parsed.flaky, ...(g.machine ? { machine: g.machine } : {}) };
  }
  return {
    time, sha, ...(tree ? { tree } : {}), branch, steps, ok: groups.length > 0 && notRun.size === 0 && Object.values(results).every(r => r.exit === 0),
    wallSeconds: Math.round(wallMs / 100) / 10, changed, jobs, load1: Math.round(load1 * 100) / 100, cpus, results, drift: [...drift.values()],
    ...(notRun.size ? { notRun: Object.fromEntries(notRun) } : {}),
  };
}

/** Records from a history file's text; lines that are not a JSON object with results are skipped. */
export function parseHistory(text) {
  const records = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r && typeof r === 'object' && r.results) records.push(r); } catch { /* a torn or foreign line */ }
  }
  return records;
}

const percentile = (sorted, p) => sorted.length === 0 ? null : sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];

/**
 * Statistics over history records: red share, wall time, red runs per step and the failed tests ranked by count.
 * `alsoPassedAtSameSha`: another run at the same HEAD sha had the test's step exit 0 (the test passed there); a strong flake signal.
 */
export function aggregateHistory(records, { since } = {}) {
  const sel = (since ? records.filter(r => r.time >= since) : records).slice().sort((a, b) => (a.time < b.time ? -1 : 1));
  const walls = sel.map(r => r.wallSeconds).filter(Number.isFinite).sort((a, b) => a - b);
  const stepRed = {}, stepNotRun = {};
  const tests = new Map();
  const driftSeen = new Map();   // records from before the drift field have none
  for (const r of sel) {
    for (const d of r.drift ?? []) {
      const key = `${d.scenario} @${d.project}`;
      const e = driftSeen.get(key) ?? { id: key, runs: 0, first: r.time, last: r.time, maxCluster: 0, lastCluster: 0 };
      e.runs++; e.last = r.time; e.maxCluster = Math.max(e.maxCluster, d.cluster); e.lastCluster = d.cluster;
      driftSeen.set(key, e);
    }
    for (const step of Object.keys(r.notRun ?? {})) stepNotRun[step] = (stepNotRun[step] ?? 0) + 1;
    for (const [step, res] of Object.entries(r.results)) {
      if (res.exit !== 0) stepRed[step] = (stepRed[step] ?? 0) + 1;
      for (const [list, key] of [[res.failed ?? [], 'failedRuns'], [res.flaky ?? [], 'flakyRuns']]) {
        for (const id of list) {
          const t = tests.get(id) ?? { id, failedRuns: 0, flakyRuns: 0, first: r.time, last: r.time, steps: new Set(), seen: [] };
          t[key]++; t.last = r.time; t.steps.add(step);
          if (r.sha && r.sha !== 'unknown') t.seen.push({ run: r, step });
          tests.set(id, t);
        }
      }
    }
  }
  const ranked = [...tests.values()].map(t => ({
    id: t.id, failedRuns: t.failedRuns, flakyRuns: t.flakyRuns, first: t.first, last: t.last, steps: [...t.steps],
    alsoPassedAtSameSha: t.seen.some(({ run, step }) => sel.some(r => r !== run && r.sha === run.sha && r.results[step]?.exit === 0)),
  })).sort((a, b) => b.failedRuns - a.failedRuns || b.flakyRuns - a.flakyRuns || (a.last < b.last ? 1 : a.last > b.last ? -1 : 0) || (a.id < b.id ? -1 : 1));
  const red = sel.filter(r => !r.ok).length;
  return {
    runs: sel.length, redRuns: red, redShare: sel.length ? red / sel.length : 0,
    wallMedianSeconds: percentile(walls, 0.5), wallP90Seconds: percentile(walls, 0.9), stepRed, stepNotRun, tests: ranked,
    drift: [...driftSeen.values()].sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0) || (a.id < b.id ? -1 : 1)),
  };
}

/** The reader's text report. */
export function historyReportLines(report) {
  const s = v => v === null ? 'n/a' : `${Math.round(v)}s`;
  const lines = [
    `runs: ${report.runs}; red: ${report.redRuns} (${(report.redShare * 100).toFixed(1)}%)`,
    `wall time: median ${s(report.wallMedianSeconds)}, p90 ${s(report.wallP90Seconds)}`,
    `red runs per step: ${Object.entries(report.stepRed).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    `runs without a step (not run): ${Object.entries(report.stepNotRun).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    '',
    'failed tests (runs failed, runs flaky, first..last; [same-sha pass] = passed in another run at the same HEAD):',
  ];
  if (report.tests.length === 0) lines.push('  none');
  for (const t of report.tests) {
    lines.push(`  ${t.failedRuns}x${t.flakyRuns ? ` +${t.flakyRuns} flaky` : ''}  ${t.first.slice(0, 10)}..${t.last.slice(0, 10)}${t.alsoPassedAtSameSha ? '  [same-sha pass]' : ''}  ${t.id}`);
  }
  lines.push('', 'drift (compares above 2 pixels that passed; runs, first..last, largest cluster; oldest first):');
  if (report.drift.length === 0) lines.push('  none');
  for (const d of report.drift) lines.push(`  ${d.runs}x  ${d.first.slice(0, 10)}..${d.last.slice(0, 10)}  cluster ${d.maxCluster}  ${d.id}`);
  return lines;
}
