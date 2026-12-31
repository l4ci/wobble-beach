import { describe, expect, it as base } from 'vitest';
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadSettings, startRemote } from '../../../scripts/gate-remote.mjs';

// The second machine is a clone in a temp folder and the connection a local bash. `flock` and `pnpm` are stand-ins on its PATH.
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

const record = (...lines: object[]) => `printf '%s\\n' ${lines.map(l => `'${JSON.stringify(l)}'`).join(' ')} > "$WB_RAN_TESTS"`;
const green = record({ planned: [] }, { ran: '1', project: 'desktop', status: 'passed' }, { end: 'passed' });
const step = (name: string, ...commands: string[]) => ({ name, commands, env: {}, list: `[desktop] › ${name}\n` });

type Step = ReturnType<typeof step>;
function makeBox() {
  const dir = mkdtempSync(join(tmpdir(), 'gate-remote-test-')), here = join(dir, 'here'), there = join(dir, 'there');
  const tool = (name: string, text: string) => { writeFileSync(join(dir, 'bin', name), `#!/bin/sh\n${text}\n`); chmodSync(join(dir, 'bin', name), 0o755); };
  mkdirSync(join(here, 'scripts'), { recursive: true }); mkdirSync(join(dir, 'bin'));
  cpSync(new URL('../../../scripts/gate-remote-worker.mjs', import.meta.url), join(here, 'scripts/gate-remote-worker.mjs'));
  writeFileSync(join(here, '.gitignore'), 'tests/visual/__out__/\nnode_modules/\n');
  git(here, 'init', '-q'); git(here, 'add', 'scripts', '.gitignore'); git(here, 'commit', '-qm', 'one');
  git(dir, 'clone', '-q', here, there);
  writeFileSync(join(here, 'new.txt'), 'only in the tested commit\n');
  git(here, 'add', 'new.txt'); git(here, 'commit', '-qm', 'two');
  tool('flock', 'exit 0'); tool('pnpm', 'exit 0');
  const settings = (more = {}) => ({ name: 'box', run: `env PATH='${join(dir, 'bin')}':"$PATH" bash -s`, directory: there, port: 1, lockWaitSeconds: 1, beatSeconds: 15, silenceSeconds: 60, maxMinutes: 5, ...more });
  const start = async (lanes: Step[][], more = {}, builds: string[] = []) => {
    const run = startRemote({ settings: settings(more), root: here, job: { builds, lanes } });
    const results = Object.fromEntries(await Promise.all([...run.steps].map(async ([name, result]) => [name, await result] as const)));
    await run.ended;
    return results;
  };
  return { dir, here, there, tool, settings, start };
}
// Each test has a box of its own, so they run side by side: most of their time is waiting.
const it = base.extend<{ box: ReturnType<typeof makeBox> }>({
  box: async ({ task: _task }, use) => { const box = makeBox(); await use(box); rmSync(box.dir, { recursive: true, force: true }); },
});

// Each case starts real processes beside the other test files: 15 s was too short on a busy machine.
describe.concurrent('startRemote', { timeout: 60_000 }, () => {
  it('runs the steps on the tested commit and brings back exit code, log and record', async ({ box: { here, there, start }, expect }) => {
    const results = await start([[step('a', 'cat new.txt "$WB_TEST_LIST"', green)], [step('b', green, 'exit 3')]], {}, ['echo built']);
    expect(results.a).toMatchObject({ code: 0, log: expect.stringContaining('only in the tested commit\n[desktop] › a') });
    expect(results.a.record).toContain('"ran":"1"');
    expect(results.b).toMatchObject({ code: 3 });
    expect(git(there, 'rev-parse', 'HEAD^{tree}')).toBe(git(here, 'rev-parse', 'HEAD^{tree}'));
  });

  it('works when the second machine has the commit already', async ({ box: { start }, expect }) => {
    await start([[step('a', green)]]);
    expect((await start([[step('a', green)]])).a).toMatchObject({ code: 0 });
  });

  it('works when the newest commit there is gone here', async ({ box: { there, start }, expect }) => {
    writeFileSync(join(there, 'scratch.txt'), 'x');
    git(there, 'add', 'scratch.txt'); git(there, 'commit', '-qm', 'scratch merge');
    expect((await start([[step('a', green)]])).a).toMatchObject({ code: 0 });
  });

  it('loses the steps that are not done when the connection stops halfway, and keeps the done one', async ({ box: { dir, start }, expect }) => {
    const results = await start([[step('a', green), step('b', 'kill -9 $(cat "$PWD/../shell.pid")', 'sleep 30'), step('c', green)]], { run: `sh -c 'echo $$ > "${dir}/shell.pid"; exec env PATH="${join(dir, 'bin')}:$PATH" bash -s'` });
    expect(results.a).toMatchObject({ code: 0 });
    expect(results.b.lost).toContain('connection ended');
    expect(results.c.lost).toContain('connection ended');
  });

  it('brings back a large log whole while signs of life go on', async ({ box: { start }, expect }) => {
    // Random text does not shrink, so the result is far longer than a pipe takes at once.
    const results = await start([[step('a', `node -e 'process.stdout.write(require("crypto").randomBytes(1e6).toString("base64"))'`, green)]], { beatSeconds: 0.01 });
    expect(results.a.lost).toBeUndefined();
    expect(results.a.log!.length).toBeGreaterThan(1.3e6);
  });

  it('loses the steps when no sign of life comes', async ({ box: { start }, expect }) => {
    expect((await start([[step('a', 'sleep 30')]], { silenceSeconds: 1 })).a.lost).toBe('no sign of life for 1 s');
  });

  it('loses a step whose record has no end, whatever its exit code', async ({ box: { start }, expect }) => {
    const results = await start([[step('a', record({ planned: [] }))]]);
    expect(results.a.lost).toContain('without a complete record');
  });

  it('loses a step that changed the files there', async ({ box: { start }, expect }) => {
    expect((await start([[step('a', green, 'echo x > new.txt')]])).a.lost).toContain('files changed');
  });

  it.each([
    ['it does not wake', { wake: 'exit 1' }, 'does not wake up'],
    ['its sleep cannot be paused', { pause: 'exit 1' }, 'cannot be paused'],
    ['it does not answer', { run: 'false' }, 'does not answer'],
    ['the folder is missing', { directory: '/nowhere' }, 'does not answer'],
  ])('loses every step when %s', async (_, more, reason) => {
    const { dir, start } = makeBox();
    expect((await start([[step('a', green)]], more)).a.lost).toContain(reason);
    rmSync(dir, { recursive: true, force: true });
  });

  it('loses every step when the lock is taken or the install fails', async ({ box: { tool, start }, expect }) => {
    tool('flock', 'exit 1');
    expect((await start([[step('a', green)]])).a.lost).toContain('holds its lock');
    tool('flock', 'exit 0'); tool('pnpm', 'exit 1');
    expect((await start([[step('a', green)]])).a.lost).toContain('pnpm install failed');
  });

  it('keeps two runs at the same time apart', async ({ box: { dir, here, there, tool, settings }, expect }) => {
    // A real lock on descriptor 9, held by the shell, and an install slow enough for the other run to arrive.
    tool('flock', `exec perl -e 'use Fcntl q(:flock); open(my $f, ">&=9") or exit 1; flock($f, LOCK_EX) or exit 1'`);
    tool('pnpm', 'sleep 0.5');
    const other = join(dir, 'other');
    git(dir, 'clone', '-q', here, other);
    writeFileSync(join(other, 'new.txt'), 'the other commit\n');
    git(other, 'add', 'new.txt'); git(other, 'commit', '-qm', 'three');
    const show = (root: string, text: string) => {
      const run = startRemote({ settings: settings({ directory: there }), root, job: { builds: [], lanes: [[step('a', `echo ${text}; cat new.txt`, green)]] } });
      return Promise.all([run.steps.get('a')!, run.ended]).then(([result]) => result);
    };
    const [first, second] = await Promise.all([show(here, 'job-one'), show(other, 'job-two')]);
    expect(first.log).toContain('\njob-one\nonly in the tested commit\n');
    expect(second.log).toContain('\njob-two\nthe other commit\n');
  });

  it('does not send a checkout with uncommitted files', async ({ box: { here, start }, expect }) => {
    writeFileSync(join(here, 'loose.txt'), 'x');
    expect((await start([[step('a', green)]])).a.lost).toContain('uncommitted files');
  });

  it('takes the pause back after the run, also after a failed one', async ({ box: { dir, start }, expect }) => {
    const log = join(dir, 'sleep.log');
    await start([[step('a', green)]], { pause: `echo pause >> '${log}'`, resume: `echo resume >> '${log}'` });
    await start([[step('a', green)]], { run: 'false', pause: `echo pause >> '${log}'`, resume: `echo resume >> '${log}'` });
    expect(readFileSync(log, 'utf8')).toBe('pause\nresume\npause\nresume\n');
  });

  it('starts no further step after finish()', async ({ box: { dir, here, settings }, expect }) => {
    const run = startRemote({ settings: settings(), root: here, job: { builds: [], lanes: [[step('a', 'sleep 1', green), step('b', `touch '${dir}/b-ran'`, green)]] }, onEvent: e => { if (e.started === 'a') run.finish(); } });
    expect(await run.steps.get('a')).toMatchObject({ code: 0 });
    expect(await run.steps.get('b')).toEqual({ lost: 'it did not start this step' });
    await run.ended;
    expect(existsSync(join(dir, 'b-ran'))).toBe(false);
  });
});

describe('loadSettings', () => {
  it('tells why it cannot be used', ({ box: { dir } }) => {
    const file = join(dir, 's.json');
    expect(loadSettings(file).reason).toContain('no settings file');
    writeFileSync(file, '{');
    expect(loadSettings(file).reason).toContain('is no JSON');
    writeFileSync(file, '{"name":"box","run":"x"}');
    expect(loadSettings(file).reason).toContain('has no "directory"');
    writeFileSync(file, '{"name":"box","run":"x","directory":"~/d"}');
    expect(loadSettings(file).settings).toMatchObject({ name: 'box', silenceSeconds: 90 });
  });
});
