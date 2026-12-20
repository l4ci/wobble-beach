// Machine-wide limit on parallel browser workers across worktrees (#2754).
// Only erasable TypeScript and node: imports: unit tests load this file in plain Node child processes.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

type Environment = Readonly<Record<string, string | undefined>>;

export interface BrowserSlotOptions {
  /** Pool directory, shared by every run that counts against the same budget. */
  dir: string;
  /** Browser workers allowed at once; a larger request is capped at it. */
  budget: number;
  /** Who holds the slots, shown to waiting runs. */
  label?: string;
  pollMs?: number;
  /** Interval between waiting lines; the first comes at once. */
  noticeMs?: number;
  /** A mutex older than this was left by a killed process. It is held for milliseconds. */
  staleMutexMs?: number;
  log?: (line: string) => void;
}

interface Holder { pid: number; tokens: number; label: string; started: number }

const DEFAULT_BUDGET = 4;

/** WB_BROWSER_WORKERS: browser workers machine-wide, default 4 (the train's 2 plus one worker run at 2); 0 turns the limit off. */
export function browserSlotBudget(env: Environment): number {
  const raw = env.WB_BROWSER_WORKERS ?? String(DEFAULT_BUDGET);
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || value > 64) {
    throw new Error(`WB_BROWSER_WORKERS must be an integer in 0..64 (0 turns the limit off), got "${raw}"`);
  }
  return value;
}

/** The project temp root of the main checkout (what `rota git tmp-dir` prints), so all worktrees share one pool. */
export function browserSlotDir(env: Environment, cwd: string): string {
  if (env.WB_BROWSER_SLOTS_DIR) return env.WB_BROWSER_SLOTS_DIR;
  try {
    const common = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return join(dirname(common), '.rota', 'tmp', 'browser-slots');
  } catch {
    return join(tmpdir(), 'wobble-beach-browser-slots');
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(done => setTimeout(done, ms));
}

async function withMutex<T>(dir: string, staleMs: number, body: () => T): Promise<T> {
  const mutex = join(dir, 'mutex');
  for (;;) {
    try {
      mkdirSync(mutex);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(mutex).mtimeMs > staleMs) rmSync(mutex, { recursive: true, force: true });
      } catch { /* released meanwhile */ }
      await sleep(5);
    }
  }
  try {
    return body();
  } finally {
    rmSync(mutex, { recursive: true, force: true });
  }
}

/** Live holders; files of ended processes and unreadable leftovers are removed. */
function liveHolders(holders: string): Holder[] {
  const live: Holder[] = [];
  for (const name of readdirSync(holders)) {
    const path = join(holders, name);
    try {
      const holder = JSON.parse(readFileSync(path, 'utf8')) as Holder;
      if (Number.isSafeInteger(holder.pid) && alive(holder.pid)) {
        live.push(holder);
        continue;
      }
    } catch { /* a torn or foreign file counts as stale */ }
    rmSync(path, { force: true });
  }
  return live;
}

/** Waits until `tokens` browser workers fit the budget; resolves to an idempotent release. */
export async function acquireBrowserSlots(tokens: number, options: BrowserSlotOptions): Promise<() => void> {
  const { dir, budget, label = 'run', pollMs = 1_000, noticeMs = 30_000, staleMutexMs = 10_000, log = line => process.stderr.write(`${line}\n`) } = options;
  const wanted = Math.max(1, Math.min(tokens, budget));
  const holders = join(dir, 'holders');
  const file = join(holders, `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`);
  let lastNotice = -Infinity;
  let waited = false;
  for (;;) {
    mkdirSync(holders, { recursive: true }); // again each round: a temp reaper may clear the pool while a run waits
    const others = await withMutex(dir, staleMutexMs, () => {
      const live = liveHolders(holders);
      if (live.reduce((sum, holder) => sum + holder.tokens, 0) + wanted > budget) return live;
      writeFileSync(file, JSON.stringify({ pid: process.pid, tokens: wanted, label, started: Date.now() } satisfies Holder));
      return undefined;
    });
    if (!others) break;
    if (Date.now() - lastNotice >= noticeMs) {
      lastNotice = Date.now();
      waited = true;
      const held = others.map(holder => `pid ${holder.pid} ${holder.label} (${holder.tokens})`).join(', ');
      log(`browser slots: waiting for ${wanted} of ${budget} browser workers (WB_BROWSER_WORKERS); held by ${held}; pool ${dir}`);
    }
    await sleep(pollMs);
  }
  if (waited) log(`browser slots: got ${wanted} of ${budget} browser workers`);
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    process.off('exit', release);
    try { unlinkSync(file); } catch { /* already gone */ }
  };
  process.on('exit', release);
  return release;
}
