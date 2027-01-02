import { describe, it as base } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// The whole `gate.mjs`, with and without `--remote`, in a small repository. Playwright is a stand-in that knows two tests per suite (one Chromium, one Safari),
// honours --list and --test-list and writes the record the real reporter writes; the second machine is a clone behind a local bash.
const source = new URL('../../../', import.meta.url);
const PLAYWRIGHT = `#!/usr/bin/env node
import * as fs from 'node:fs';
const args = process.argv.slice(2), env = process.env;
const suite = args.includes('-c') ? args[args.indexOf('-c') + 1].replace('.config', '') : 'visual';
const projects = { visual: ['desktop', 'webkit'], engines: ['chromium', 'webkit'], ui: ['chromium', 'webkit'], accounts: [''] }[suite];
const all = projects.map(project => ({ id: suite + project, project, file: 'a.spec.ts', titles: ['works'] }));
const line = t => (t.project ? '[' + t.project + '] › ' : '') + t.file + ' › works';
const chosen = args.includes('--test-list') ? fs.readFileSync(args[args.indexOf('--test-list') + 1], 'utf8').split('\\n') : all.map(line);
const planned = all.filter(t => chosen.includes(line(t)));
const out = [{ planned }];
if (!args.includes('--list')) for (const t of planned) if (env.FAKE_LOSE !== t.id) out.push({ ran: t.id, project: t.project, status: env.FAKE_SKIPPED === t.id ? 'skipped' : env.FAKE_FAIL === t.id ? 'failed' : 'passed' });
fs.writeFileSync(env.WB_RAN_TESTS, [...out, { end: 'passed' }].map(l => JSON.stringify(l) + '\\n').join(''));
const red = !args.includes('--list') && planned.some(t => t.id === env.FAKE_FAIL);
console.log(red ? '  1 failed\\n    [desktop] › a.spec.ts:1:1 › works' : '  ' + planned.length + ' passed (1s)');
process.exitCode = red ? 1 : 0;
`;
const PNPM = `#!/bin/sh
[ "$1" = install ] && exit 0
run=$(node -p "require('./package.json').scripts['$1']"); shift
exec sh -c "$run \\"\\$@\\"" sh "$@"
`;

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'gate-two-')), here = join(dir, 'here'), bin = join(dir, 'bin');
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' });
  mkdirSync(join(here, 'tests/support'), { recursive: true }); mkdirSync(bin);
  cpSync(new URL('scripts', source), join(here, 'scripts'), { recursive: true });
  cpSync(new URL('tests/support/browser-slots.ts', source), join(here, 'tests/support/browser-slots.ts'));
  for (const [name, text] of [['playwright', PLAYWRIGHT], ['pnpm', PNPM], ['flock', '#!/bin/sh\nexit 0\n']] as const) { writeFileSync(join(bin, name), text); chmodSync(join(bin, name), 0o755); }
  writeFileSync(join(here, '.gitignore'), 'tests/visual/__out__/\n');
  writeFileSync(join(here, 'package.json'), JSON.stringify({ type: 'module', scripts: {
    'build:test': 'true', 'build:cloud:test': 'sh "${FAKE_BUILD:-/dev/null}"', check: 'sh "${FAKE_CHECK:-/dev/null}"', 'check:ui-library': 'true', 'test:assets': 'true', 'test:deploy': 'sh "${FAKE_DEPLOY:-/dev/null}"',
    'test:visual': 'pnpm build:test && pnpm build:cloud:test && playwright test', 'test:engines': 'playwright test -c engines.config',
    'test:ui-library': 'playwright test -c ui.config', 'test:accounts': 'playwright test -c accounts.config',
  } }));
  git(here, 'init', '-q'); git(here, 'add', '.'); git(here, 'commit', '-qm', 'one'); git(dir, 'clone', '-q', here, 'there');
  const path = `${bin}:${process.env.PATH}`;
  const gate = (options: { run?: string; env?: Record<string, string>; alone?: boolean } = {}) => new Promise<{ code: number; out: string; history: { ok: boolean; tree: string; notRun?: Record<string, string>; results: Record<string, { machine?: string; exit?: number }> } }>((resolve, reject) => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ name: 'box', run: options.run ?? `env PATH='${bin}':"$PATH" bash -s`, directory: join(dir, 'there') }));
    const { PORT: _port, ROTA_PORT_BASE: _base, ...env } = process.env;
    execFile(process.execPath, ['scripts/gate.mjs', '--serial', ...(options.alone ? [] : ['--remote'])], { cwd: here, encoding: 'utf8', env: { ...env, PATH: path, WB_BROWSER_WORKERS: '0', WB_GATE_REMOTE: join(dir, 'settings.json'), WB_GATE_HISTORY: join(dir, 'history.jsonl'), ...options.env } },
      (error, stdout, stderr) => existsSync(join(dir, 'history.jsonl')) ? resolve({ code: error ? 1 : 0, out: stdout + stderr, history: JSON.parse(readFileSync(join(dir, 'history.jsonl'), 'utf8').trim().split('\n').at(-1)!) }) : reject(new Error(stdout + stderr)));
  });
  return { dir, gate, tree: execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { cwd: here, encoding: 'utf8' }).trim() };
}
const it = base.extend<{ repo: ReturnType<typeof makeRepo> }>({
  repo: async ({ task: _task }, use) => { const repo = makeRepo(); await use(repo); rmSync(repo.dir, { recursive: true, force: true }); },
});
const machines = (history: { results: Record<string, { machine?: string }> }) => Object.fromEntries(Object.entries(history.results).filter(([name]) => name.endsWith('-away')).map(([name, r]) => [name, r.machine]));

// Each case starts the whole gate script as a process, some twice, beside the other test files: 15 s was too short on a busy machine.
describe.concurrent('gate --remote', { timeout: 60_000 }, () => {
  it('is green when both machines ran their part, and names tree and machine', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate();
    expect(out).toContain('every test ran once: visual 2, engines 2, ui-library 2, accounts 1');
    expect(code).toBe(0);
    expect(out).toContain(`tree ${repo.tree} on both machines`);
    expect(out).toMatch(/visual-away: passed in \S+ on box/);
    expect(out).toMatch(/ visual: passed in \S+ on this machine/);
    expect(history.tree).toBe(repo.tree);
    expect(machines(history)).toEqual({ 'visual-away': 'box', 'engines-away': 'box', 'ui-library-away': 'box', 'accounts-away': 'box' });
  });

  it('runs the whole list on this machine when the second one does not answer, and says why', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ run: 'false' });
    expect(out).toContain('visual-away did not finish on box: it does not answer; it runs on this machine');
    expect(out).toContain('every test ran once: visual 2, engines 2, ui-library 2, accounts 1');
    expect(code).toBe(0);
    expect(out).toContain(`tree ${repo.tree}\n`);
    expect(machines(history)).toEqual({ 'visual-away': undefined, 'engines-away': undefined, 'ui-library-away': undefined, 'accounts-away': undefined });
  });

  it('is red when a test did not run, although every step passed', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ env: { FAKE_LOSE: 'visualdesktop' } });
    expect(history.ok).toBe(false);
    expect(out).toContain('visual: did not run: [desktop] › a.spec.ts › works');
    expect(code).toBe(1);
  });

  it('is red when a test was skipped on the second machine only', async ({ repo, expect }) => {
    const { code, out } = await repo.gate({ env: { FAKE_SKIPPED: 'visualdesktop' } });
    expect(out).toContain('visual: skipped on the second machine (add it to LOCAL_ONLY or REMOTE_SKIPS): [desktop] › a.spec.ts › works');
    expect(code).toBe(1);
  });

  it('stays green when a test is skipped on this machine, as without --remote', async ({ repo, expect }) => {
    expect((await repo.gate({ env: { FAKE_SKIPPED: 'visualwebkit' } })).code).toBe(0);
    expect((await repo.gate({ run: 'false', env: { FAKE_SKIPPED: 'visualdesktop' } })).code).toBe(0);
  });

  it('is red when a test fails on the second machine, and does not run it again here', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ env: { FAKE_FAIL: 'visualdesktop' } });
    expect(out).toMatch(/x visual-away FAILED .* on box/);
    expect(out).not.toContain('it runs on this machine');
    expect(code).toBe(1);
    expect(history.ok).toBe(false);
    expect(history.results['visual-away']).toMatchObject({ machine: 'box', exit: 1 });
  });

  it('is red when the tree of this checkout changed during the run, and names the tree it started with', async ({ repo, expect }) => {
    const script = join(repo.dir, 'commit.sh');
    writeFileSync(script, 'echo x > late.txt; git add late.txt; git -c user.name=t -c user.email=t@example.invalid -c commit.gpgsign=false commit -qm late\n');
    const { code, out, history } = await repo.gate({ env: { FAKE_DEPLOY: script } });
    expect(out).toContain(`tree ${repo.tree}`);
    expect(out).toMatch(/the tree of this checkout changed during the run/);
    expect(code).toBe(1);
    expect(history).toMatchObject({ ok: false, tree: repo.tree });
  });
});

describe.concurrent('gate after a red step', { timeout: 60_000 }, () => {
  /** A script that fails, for the step that names it. */
  const red = (dir: string) => { const script = join(dir, 'red.sh'); writeFileSync(script, 'exit 1\n'); return script; };
  const started = (out: string) => [...out.matchAll(/^> (\S+) started/gm)].map(m => m[1]);

  it('runs every other step, shortest first, and stays red', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ alone: true, env: { FAKE_CHECK: red(repo.dir) } });
    expect(started(out)).toEqual(['build-dist', 'build-cloud', 'assets', 'check', 'accounts', 'deploy', 'engines', 'ui-library', 'visual']);
    expect(out).toMatch(/x check FAILED/);
    expect(out).not.toContain('not run');
    expect(code).toBe(1);
    expect(history.ok).toBe(false);
    expect(Object.keys(history.results)).toHaveLength(9);
  });

  it('names the steps whose need failed, in the summary and the history', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ alone: true, env: { FAKE_BUILD: red(repo.dir) } });
    expect(started(out)).toEqual(['build-dist', 'build-cloud', 'assets', 'check', 'accounts', 'deploy', 'ui-library']);
    expect(out).toContain('  visual: not run (needs build-cloud, which failed)\n');
    expect(out).toContain('  engines: not run (needs build-cloud, which failed)\n');
    expect(code).toBe(1);
    expect(history.notRun).toEqual({ visual: 'needs build-cloud, which failed', engines: 'needs build-cloud, which failed' });
  });

  it('goes on after a red step on the second machine and after one here', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ env: { FAKE_FAIL: 'visualdesktop', FAKE_CHECK: red(repo.dir) } });
    expect(Object.values(machines(history))).toEqual(['box', 'box', 'box', 'box']);
    expect(Object.keys(history.results)).toEqual(expect.arrayContaining(['visual', 'engines', 'ui-library', 'accounts-away', 'assets', 'deploy']));
    expect(out).not.toContain('not run');
    expect(code).toBe(1);
  });

  it('runs what the second machine could not do here, also after a red step', async ({ repo, expect }) => {
    const { code, out, history } = await repo.gate({ run: 'false', env: { FAKE_CHECK: red(repo.dir) } });
    expect(started(out)).toEqual(expect.arrayContaining(['visual-away', 'engines-away', 'ui-library-away', 'accounts-away']));
    expect(out).not.toContain('not run');
    expect(Object.keys(history.results)).toHaveLength(12);
    expect(code).toBe(1);
  });

  it('says both reasons for a step that neither machine could run', async ({ repo, expect }) => {
    const { code, out } = await repo.gate({ env: { FAKE_BUILD: red(repo.dir) } });
    expect(out).toContain('visual-away: not run (needs build-cloud, which failed; it did not finish on box: the build ended with exit 1)');
    expect(code).toBe(1);
  });
});
