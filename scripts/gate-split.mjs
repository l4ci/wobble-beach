// Pure helpers for a gate on two machines (`pnpm gate --remote`): which tests run where, the list files Playwright reads,
// and the comparison of the tests that ran with the full list. No I/O here; tests/unit/scripts/gate-split.test.ts covers it.
// A test is `{ id, project, file, titles }` as tests/support/ran-tests-reporter.mjs writes it; id and project together name it.

import { GATE_STEPS } from './gate-lib.mjs';

/** Playwright projects that run on the second machine, per suite. Any other project, Safari above all, stays on this one. */
export const REMOTE_PROJECTS = {
  visual: ['desktop', 'mobile'],
  engines: ['chromium'],
  'ui-library': ['chromium'],
  accounts: [''], // its config names no project
};

/**
 * Chromium tests that stay on this machine because the second one draws other pixels or measures other letter widths.
 * `title` is one of the test's titles, or its start; without it the whole file stays.
 */
export const LOCAL_ONLY = [
  { suite: 'visual', file: 'compare.spec.ts', why: 'compares with the reference pictures, which were drawn on a Mac' },
  { suite: 'visual', file: 'heron.spec.ts', why: 'compares with reference pictures (expectMatchesRef)' },
  { suite: 'visual', file: 'hud-ball-preview.spec.ts', why: 'compares with reference pictures (expectMatchesRef)' },
  { suite: 'visual', file: 'set-break.spec.ts', why: 'compares with reference pictures (expectMatchesRef)' },
  { suite: 'visual', file: 'set-progress.spec.ts', why: 'compares with reference pictures (expectMatchesRef)' },
  { suite: 'ui-library', file: 'icon-adapters.spec.ts', title: 'device chip boxes retain height and normalize former emoji advances', why: 'measures the emoji font of the Mac' },
  { suite: 'ui-library', file: 'icon-adapters.spec.ts', title: 'rule chip boxes retain height and normalize former emoji advances', why: 'measures the emoji font of the Mac' },
  { suite: 'ui-library', file: 'tile-names.spec.ts', title: 'every wardrobe name is whole and the prices of a row share one baseline', why: 'letter widths differ on Linux in some languages' },
  { suite: 'ui-library', file: 'font-fallback.spec.ts', title: 'the metric-matched fallback faces keep the width and line height of the web fonts', why: 'measures the local Arial fonts and skips without them' },
];

/**
 * Tests that may skip on the second machine because they skip on this one too, in the form of LOCAL_ONLY. Any other skip there makes the
 * gate red: the test would have run on no machine. Empty today, since the Chromium tests skip nothing on a Mac.
 */
export const REMOTE_SKIPS = [];

const matches = (entry, suite, test) => entry.suite === suite && entry.file === test.file && (!entry.title || test.titles.some(title => title.startsWith(entry.title)));

/** Splits a suite's full list: every test goes to exactly one side, an unknown project to `local`. */
export function splitTests(suite, tests) {
  const projects = REMOTE_PROJECTS[suite] ?? [];
  const local = [], remote = [];
  for (const test of tests) {
    const here = !projects.includes(test.project)
      || LOCAL_ONLY.some(entry => matches(entry, suite, test));
    (here ? local : remote).push(test);
  }
  return { local, remote };
}

const nameOf = test => [...(test.project ? [`[${test.project}]`] : []), test.file, ...test.titles].join(' › ');

/** The content of a `playwright test --test-list` file. */
export function testListText(tests) {
  return tests.map(test => `${nameOf(test)}\n`).join('');
}

/** Reads a record of tests/support/ran-tests-reporter.mjs. Lines after a broken one do not count: a run that stopped halfway has not `ended`. */
export function parseRecord(text) {
  const record = { planned: [], ran: [], ended: false };
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let entry;
    try { entry = JSON.parse(line); } catch { break; }
    if (entry.planned) record.planned = entry.planned;
    else if (entry.ran) record.ran.push({ id: entry.ran, project: entry.project, status: entry.status });
    else if (entry.end) record.ended = true;
  }
  return record;
}

/**
 * What is wrong when `runs` (`{ ran, away }`, away for the second machine) should hold every test of the full list exactly once. Empty when
 * nothing is. A test skipped on the second machine did not run, unless `skips` lists it.
 */
export function coverageProblems(suite, full, runs, skips = REMOTE_SKIPS) {
  if (full.length === 0) return [`${suite}: the full list of tests is empty`];
  const key = test => `${test.id} [${test.project}]`;
  const seen = new Map(full.map(test => [key(test), { count: 0, skipped: false }]));
  const problems = [];
  for (const { ran, away } of runs) for (const test of ran) {
    const entry = seen.get(key(test));
    if (!entry) { problems.push(`${suite}: not in the full list: ${key(test)}`); continue; }
    entry.count++;
    if (away && test.status === 'skipped') entry.skipped = true;
  }
  for (const test of full) {
    const { count, skipped } = seen.get(key(test));
    if (count === 0) problems.push(`${suite}: did not run: ${nameOf(test)}`);
    if (count > 1) problems.push(`${suite}: ran ${count} times: ${nameOf(test)}`);
    if (skipped && !skips.some(entry => matches(entry, suite, test))) problems.push(`${suite}: skipped on the second machine (add it to LOCAL_ONLY or REMOTE_SKIPS): ${nameOf(test)}`);
  }
  return problems;
}

/** Added to a suite's Playwright command, the last one of its step: run the tests of a list and record them. The files come from the environment. */
const LISTED = ' --test-list "$WB_TEST_LIST" --add-reporter tests/support/ran-tests-reporter.mjs';
const withList = commands => commands.map((command, i) => i === commands.length - 1 ? command + LISTED : command);

/**
 * The groups of a gate (gateGroups) for two machines. `parts` holds the split lists per suite (`{ local, remote }`). A suite's group keeps
 * the tests that stay here (it goes when none do), and `<suite>-away` holds the others. An away group can come back to this machine,
 * so it starts after the steps that use its ports are over. `files(name)` names the list and record file of a group.
 */
export function twoMachineGroups(groups, parts, files) {
  const listed = (group, name) => {
    const { list, record } = files(name);
    return { ...group, name, suite: group.name, commands: withList(group.commands), env: { ...group.env, WB_TEST_LIST: list, WB_RAN_TESTS: record } };
  };
  const stays = name => !parts[name] || parts[name].local.length > 0;
  return groups.flatMap(group => {
    const part = parts[group.name];
    const needs = group.needs.filter(stays);
    const after = group.after.filter(stays);
    if (!part) return [{ ...group, needs, after }];
    const samePorts = [group.name, ...GATE_STEPS.filter(s => s.portsOf === group.name).map(s => s.name)]
      .filter(name => stays(name) && groups.some(g => g.name === name));
    return [
      ...(part.local.length ? [{ ...listed(group, group.name), needs, after }] : []),
      ...(part.remote.length ? [{ ...listed(group, `${group.name}-away`), needs, after: [...after, ...samePorts], away: true }] : []),
    ];
  });
}

/** What the second machine runs for these groups (scripts/gate-remote-worker.mjs): the shared builds, then the away groups in the lanes of the step table. */
export function remoteJob(groups, parts, port) {
  const lanes = [];
  let next = port;
  for (const step of GATE_STEPS.filter(s => s.remote)) {
    const group = groups.find(g => g.away && g.suite === step.name);
    if (!group) continue;
    (lanes[step.remote.lane] ??= []).push({
      name: group.name, commands: group.commands, env: { PORT: String(next), PW_WORKERS: String(step.remote.workers) },
      list: testListText(parts[step.name].remote),
    });
    next += 10;
  }
  return { builds: groups.filter(g => g.name.startsWith('build-')).flatMap(g => g.commands), lanes: lanes.filter(Boolean) };
}
