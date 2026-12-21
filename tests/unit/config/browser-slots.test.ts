import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireBrowserSlots, browserSlotBudget, browserSlotDir, processStart, reserveBrowserSlots, servesTrain, workersInUse } from '../../support/browser-slots';
import browserSlotsSetup from '../../support/browser-slots-setup';

const moduleUrl = pathToFileURL(resolve(__dirname, '../../support/browser-slots.ts')).href;
const dirs: string[] = [];
const children: ChildProcess[] = [];

function scratch(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-browser-slots-'));
  dirs.push(dir);
  return dir;
}

function node(script: string, args: string[] = []): ChildProcess {
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  return child;
}

async function exited(child: ChildProcess): Promise<{ code: number | null; stdout: string; stderr: string }> {
  let stdout = '', stderr = '';
  child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString(); });
  child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString(); });
  await Promise.all([child.stdout, child.stderr].map(stream => new Promise(done => stream?.on('close', done))));
  // exitCode is set once Node has reaped the child: before that, its pid still answers kill(pid, 0).
  while (child.exitCode === null && child.signalCode === null) await new Promise(r => setTimeout(r, 5));
  return { code: child.exitCode, stdout, stderr };
}

/** A pid that certainly ran and has ended. */
async function deadPid(): Promise<number> {
  const child = node('');
  await exited(child);
  return child.pid!;
}

function holder(dir: string, pid: number, tokens: number, started = processStart(pid)): void {
  mkdirSync(join(dir, 'holders'), { recursive: true });
  writeFileSync(join(dir, 'holders', `${pid}-test.json`), JSON.stringify({ pid, tokens, label: 'engines in w9', started }));
}

/** A child process whose stdout lines the test can wait for. */
function watched(script: string, args: string[] = []) {
  const child = node(script, args);
  let out = '';
  child.stdout?.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  child.stderr?.on('data', (chunk: Buffer) => { out += chunk.toString(); });
  return {
    child,
    has: (text: string) => out.includes(text),
    async until(text: string, ms = 5_000) {
      for (const end = Date.now() + ms; !out.includes(text); await new Promise(r => setTimeout(r, 10))) {
        if (Date.now() > end) throw new Error(`no "${text}" within ${ms} ms; output so far:\n${out}`);
      }
    },
  };
}

const settle = () => new Promise(r => setTimeout(r, 300));

/** A child that takes `tokens` from the pool (budget 4), prints "acquired", then holds them until killed. */
const worker = (dir: string, tokens: number) => watched(`
  const { acquireBrowserSlots } = await import(${JSON.stringify(moduleUrl)});
  await acquireBrowserSlots(${tokens}, { dir: process.argv[1], budget: 4, pollMs: 10, noticeMs: 60_000, label: 'worker' });
  console.log('acquired');
  setTimeout(() => {}, 60_000);
`, [dir]);

afterEach(() => {
  for (const child of children.splice(0)) child.kill('SIGKILL');
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('browser slot budget', () => {
  it('defaults to four browser workers, reads WB_BROWSER_WORKERS and turns off at 0', () => {
    expect(browserSlotBudget({})).toBe(4);
    expect(browserSlotBudget({ WB_BROWSER_WORKERS: '6' })).toBe(6);
    expect(browserSlotBudget({ WB_BROWSER_WORKERS: '0' })).toBe(0);
    for (const bad of ['-1', '2.5', 'many', '65']) {
      expect(() => browserSlotBudget({ WB_BROWSER_WORKERS: bad })).toThrow(/WB_BROWSER_WORKERS/);
    }
  });

  it('shares one directory between worktrees: the main checkout .rota/tmp, unless overridden', () => {
    expect(browserSlotDir({ WB_BROWSER_SLOTS_DIR: '/x/y' }, process.cwd())).toBe('/x/y');
    expect(browserSlotDir({}, process.cwd())).toMatch(/[/\\]\.rota[/\\]tmp[/\\]browser-slots$/);
    expect(browserSlotDir({}, process.cwd()).includes('.worktrees')).toBe(false);
  });
});

describe('browser slot limit', () => {
  // AC-3: several processes against one pool never hold more browser workers than the budget.
  it('never lets concurrent runs in separate processes exceed the budget', async () => {
    const dir = scratch();
    mkdirSync(join(dir, 'active'));
    const script = `
      import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
      import { join } from 'node:path';
      const { acquireBrowserSlots } = await import(${JSON.stringify(moduleUrl)});
      const [dir, tokens] = [process.argv[1], Number(process.argv[2])];
      const release = await acquireBrowserSlots(tokens, { dir, budget: 4, pollMs: 10, noticeMs: 60_000, log: () => {} });
      const mine = join(dir, 'active', String(process.pid));
      writeFileSync(mine, String(tokens));
      const held = readdirSync(join(dir, 'active')).reduce((sum, f) => { try { return sum + Number(readFileSync(join(dir, 'active', f), 'utf8')); } catch { return sum; } }, 0);
      await new Promise(r => setTimeout(r, 150));
      rmSync(mine);
      release();
      process.stdout.write(String(held));
    `;
    const runs = ['2', '2', '2', '2', '1', '3'].map(tokens => exited(node(script, [dir, tokens])));
    const results = await Promise.all(runs);
    for (const result of results) expect(result.stderr).toBe('');
    const held = results.map(result => Number(result.stdout));
    expect(Math.max(...held)).toBeLessThanOrEqual(4);
    expect(Math.max(...held)).toBeGreaterThan(2); // runs did overlap: the limit is a count, not a lock
  }, 20_000);

  it('caps a request larger than the budget at the budget', async () => {
    const dir = scratch();
    const release = await acquireBrowserSlots(9, { dir, budget: 4, pollMs: 10, log: () => {} });
    const lines: string[] = [];
    const second = acquireBrowserSlots(1, { dir, budget: 4, pollMs: 10, noticeMs: 0, log: line => lines.push(line) });
    await new Promise(r => setTimeout(r, 80));
    expect(lines.join('\n')).toMatch(/waiting for 1 of 4 browser workers/);
    release();
    (await second)();
  });

  // AC-4: the wait says what it waits for, and a dead holder never blocks.
  it('reports what it waits for on the log and goes on when the holder process dies', async () => {
    const dir = scratch();
    const sleeper = node('setTimeout(() => {}, 60_000)');
    holder(dir, sleeper.pid!, 4);
    const lines: string[] = [];
    let done = false;
    const waiting = acquireBrowserSlots(2, { dir, budget: 4, pollMs: 10, noticeMs: 0, log: line => lines.push(line) })
      .then(release => { done = true; return release; });
    await new Promise(r => setTimeout(r, 100));
    expect(done).toBe(false);
    expect(lines[0]).toMatch(/waiting for 2 of 4 browser workers/);
    expect(lines[0]).toContain(`pid ${sleeper.pid} engines in w9 (4)`);
    sleeper.kill('SIGKILL');
    (await waiting)();
    expect(done).toBe(true);
  });

  it('drops a holder whose process has already ended', async () => {
    const dir = scratch();
    holder(dir, await deadPid(), 4, 'Mon Jan  1 00:00:00 2001');
    const lines: string[] = [];
    (await acquireBrowserSlots(4, { dir, budget: 4, pollMs: 10, noticeMs: 0, log: line => lines.push(line) }))();
    expect(lines).toEqual([]);
  });

  it('breaks a mutex left behind by a killed process', async () => {
    const dir = scratch();
    mkdirSync(join(dir, 'mutex'), { recursive: true });
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(dir, 'mutex'), old, old);
    holder(dir, process.pid, 3);
    const lines: string[] = [];
    const waiting = acquireBrowserSlots(2, { dir, budget: 4, pollMs: 10, noticeMs: 0, staleMutexMs: 1_000, log: line => lines.push(line) });
    await new Promise(r => setTimeout(r, 100));
    expect(lines.join('\n')).toMatch(/waiting for 2 of 4/); // got past the stale mutex and counted the live holder
    rmSync(join(dir, 'holders'), { recursive: true });
    (await waiting)();
  });

  it('releases once, even when called twice', async () => {
    const dir = scratch();
    const first = await acquireBrowserSlots(2, { dir, budget: 2, pollMs: 10, log: () => {} });
    first();
    const second = await acquireBrowserSlots(2, { dir, budget: 2, pollMs: 10, log: () => {} });
    first();
    const lines: string[] = [];
    const third = acquireBrowserSlots(1, { dir, budget: 2, pollMs: 10, noticeMs: 0, log: line => lines.push(line) });
    await new Promise(r => setTimeout(r, 60));
    expect(lines.join('\n')).toMatch(/waiting for 1 of 2/);
    second();
    (await third)();
  });

  it('drops a holder whose pid now belongs to another process', async () => {
    const dir = scratch();
    holder(dir, process.pid, 4, 'Mon Jan  1 00:00:00 2001');
    const lines: string[] = [];
    (await acquireBrowserSlots(4, { dir, budget: 4, pollMs: 10, noticeMs: 0, log: line => lines.push(line) }))();
    expect(lines).toEqual([]);
  });

  it('serves waiting runs first come, first served: a small run does not overtake a larger one', async () => {
    const dir = scratch();
    const big = worker(dir, 3);
    await big.until('acquired');
    const three = worker(dir, 3);
    await settle();
    const one = worker(dir, 1); // 3 + 1 would fit, but the 3-worker run waits ahead of it
    await settle();
    expect(three.has('acquired')).toBe(false);
    expect(one.has('acquired')).toBe(false);
    big.child.kill('SIGKILL');
    await three.until('acquired');
    await one.until('acquired');
  }, 20_000);
});

describe('train reservation', () => {
  const trainScript = `
    const { reserveBrowserSlots } = await import(${JSON.stringify(moduleUrl)});
    const { id } = await reserveBrowserSlots(2, { dir: process.argv[1], budget: 4, label: 'train' });
    console.log('reserved ' + id);
    setTimeout(() => {}, 60_000);
  `;

  it('keeps 2 workers for a live train between its steps, and frees them when the train dies', async () => {
    const dir = scratch();
    const train = watched(trainScript, [dir]);
    await train.until('reserved ');
    const id = readdirSync(join(dir, 'holders'))[0];
    const first = worker(dir, 2);
    await first.until('acquired');
    const second = worker(dir, 2);
    await settle();
    expect(second.has('acquired')).toBe(false); // 2 reserved + 2 held: the worker cannot take the train's share

    // Two train steps with a gap between them: each gets its workers at once, the waiting worker run gets nothing.
    for (let step = 0; step < 2; step++) {
      const lines: string[] = [];
      const release = await acquireBrowserSlots(2, { dir, budget: 4, reservation: id, pollMs: 10, noticeMs: 0, log: line => lines.push(line) });
      expect(lines).toEqual([]);
      release();
      await settle();
      expect(second.has('acquired')).toBe(false);
    }

    train.child.kill('SIGKILL');
    await second.until('acquired');
  }, 20_000);

  it('counts a reservation at its size or at what its runs hold, whichever is more', () => {
    const reserve = { pid: 1, started: 's', tokens: 2, label: 'train', kind: 'reserve' as const };
    const run = (tokens: number, reservation?: string) => ({ pid: 2, started: 's', tokens, label: 'run', reservation });
    expect(workersInUse([['r', reserve]])).toBe(2);
    expect(workersInUse([['r', reserve], ['a', run(2, 'r')]])).toBe(2);
    expect(workersInUse([['r', reserve], ['a', run(2, 'r')], ['b', run(2, 'r')]])).toBe(4);
    expect(workersInUse([['r', reserve], ['a', run(1)], ['b', run(2, 'gone')]])).toBe(5);
  });
});

describe('train detection', () => {
  const table = (rows: [number, number, string][]): string => rows.map(([pid, ppid, command]) => `${pid} ${ppid} ${command}`).join('\n');

  it('sees a rota worker train or gate among the ancestors, and nothing else', () => {
    const under = (command: string): boolean =>
      servesTrain(40, { table: table([[1, 0, '/sbin/launchd'], [10, 1, command], [20, 10, 'sh -c pnpm gate'], [30, 20, 'node scripts/gate.mjs'], [40, 30, 'node playwright']]) });
    expect(under('rota worker train 2751 2756 --base main')).toBe(true);
    expect(under('/opt/homebrew/bin/rota worker gate 2760')).toBe(true);
    expect(under('rota worker done w2')).toBe(false);
    expect(under('rota worker trainer')).toBe(false);
    expect(under('vim rota worker train')).toBe(false);
  });

  it('looks only at ancestors, stops before stopAt, and survives a missing row', () => {
    const rows = table([[1, 0, '/sbin/launchd'], [5, 1, 'rota worker train 1'], [10, 5, 'zsh'], [20, 10, 'node'], [21, 10, 'rota worker gate 9']]);
    expect(servesTrain(20, { table: rows })).toBe(true);
    expect(servesTrain(20, { table: rows, stopAt: 10 })).toBe(false);
    expect(servesTrain(5, { table: rows })).toBe(false);
    expect(servesTrain(20, { table: table([[20, 99, 'node']]) })).toBe(false);
  });

  async function servesTrainUnder(parentName: string): Promise<string> {
    // The walk stops at this test process, so a real train that runs this test does not count.
    const probe = `import(${JSON.stringify(moduleUrl)}).then(m => process.stdout.write(String(m.servesTrain(process.pid, { stopAt: ${process.pid} }))))`;
    // bash's exec -a renames the process, as ps shows it; node runs as its child.
    const child = spawn('bash', ['-c', `exec -a "${parentName}" bash -c '"$0" --input-type=module -e "$1"; true' "$0" "$1"`, process.execPath, probe], { stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    return (await exited(child)).stdout;
  }

  it('reads the real process table', async () => {
    expect(await servesTrainUnder('rota worker train 2751 2756 --base main')).toBe('true');
    expect(await servesTrainUnder('rota worker done w2')).toBe('false');
  }, 20_000);
});

describe('browser slot setup', () => {
  const config = (configFile: string, workers: number) => ({ configFile, workers }) as unknown as Parameters<typeof browserSlotsSetup>[0];

  it('holds the run\'s workers under its suite and worktree name until the teardown it returns', async () => {
    const dir = scratch();
    const teardown = await browserSlotsSetup(config('/r/tests/engines/playwright.config.ts', 3), { WB_BROWSER_SLOTS_DIR: dir }, '/x/w7');
    const [file] = readdirSync(join(dir, 'holders'));
    expect(JSON.parse(readFileSync(join(dir, 'holders', file), 'utf8'))).toMatchObject({ pid: process.pid, tokens: 3, label: 'engines in w7' });
    teardown();
    expect(readdirSync(join(dir, 'holders'))).toEqual([]);
  });

  it('draws on the reservation named in WB_BROWSER_RESERVATION and labels the root config as visual', async () => {
    const dir = scratch();
    const { id, release } = await reserveBrowserSlots(2, { dir, budget: 4 });
    const teardown = await browserSlotsSetup(config('/r/playwright.config.ts', 2), { WB_BROWSER_SLOTS_DIR: dir, WB_BROWSER_RESERVATION: id }, '/x/main');
    const run = readdirSync(join(dir, 'holders')).filter(name => name !== id).map(name => JSON.parse(readFileSync(join(dir, 'holders', name), 'utf8')));
    expect(run).toMatchObject([{ reservation: id, label: 'visual in main' }]);
    teardown();
    release();
  });

  it('takes nothing when WB_BROWSER_WORKERS is 0', async () => {
    const dir = scratch();
    (await browserSlotsSetup(config('/r/playwright.config.ts', 2), { WB_BROWSER_SLOTS_DIR: dir, WB_BROWSER_WORKERS: '0' }, '/x/main'))();
    expect(() => readdirSync(join(dir, 'holders'))).toThrow();
  });
});
