import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { acquireBrowserSlots, browserSlotBudget, browserSlotDir } from '../../support/browser-slots';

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

function holder(dir: string, pid: number, tokens: number): void {
  mkdirSync(join(dir, 'holders'), { recursive: true });
  writeFileSync(join(dir, 'holders', `${pid}-test.json`), JSON.stringify({ pid, tokens, label: 'engines in w9', started: 0 }));
}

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
    holder(dir, await deadPid(), 4);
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
});
