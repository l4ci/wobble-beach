// Machine-wide limit on parallel browser workers across worktrees (#2754).
// Only erasable TypeScript and node: imports: unit tests and scripts/*.mjs load this file in plain Node.
//
// The pool directory holds three kinds of entries, all written under one mutex file:
// - holders/: runs that hold browser workers (`tokens`), optionally drawn from a reservation;
// - holders/ with kind "reserve": a train's gate or affected-specs runner keeps `tokens` for its whole life,
//   also between its suites, so worker runs cannot take them while it starts the next step;
// - queue/: worker runs waiting, served first come, first served; while a train's reservation lives, a run that fits
//   goes before a larger one that cannot (#2767), so a 3- or 4-worker run waits out the train without holding back others.
// An entry is live while its pid runs with the start time it recorded, so a dead or reused pid frees it.
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

type Environment = Readonly<Record<string, string | undefined>>;

export interface BrowserSlotOptions {
  /** Pool directory, shared by every run that counts against the same budget. */
  dir: string;
  /** Browser workers allowed at once; a larger request is capped at it. */
  budget: number;
  /** Who holds the slots, shown to waiting runs. */
  label?: string;
  /** Id of a live reservation to draw from (a train's Playwright step); such a run skips the queue. */
  reservation?: string;
  pollMs?: number;
  /** Interval between waiting lines; the first comes at once. */
  noticeMs?: number;
  /** A mutex older than this was left by a killed process. It is held for milliseconds. */
  staleMutexMs?: number;
  log?: (line: string) => void;
}

export interface Entry { pid: number; started: string; tokens: number; label: string; kind?: 'reserve'; reservation?: string }

const DEFAULT_BUDGET = 4;
const DEFAULT_RESERVATION = 2;

/** WB_BROWSER_WORKERS: browser workers machine-wide, default 4 (a train's 2 plus one worker run at 2); 0 turns the limit off. */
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

/** Start times by pid, as `ps` prints them; a pid that no longer runs is missing. */
function startTimes(pids: number[]): Map<number, string> {
  const found = new Map<number, string>();
  if (pids.length === 0) return found;
  let out: string;
  try {
    out = execFileSync('ps', ['-o', 'pid=,lstart=', '-p', [...new Set(pids)].join(',')], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' }, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch (error) {
    out = String((error as { stdout?: string }).stdout ?? ''); // ps exits 1 when one of the pids has ended
  }
  for (const line of out.split('\n')) {
    const match = /^\s*(\d+)\s+(\S.*?)\s*$/.exec(line);
    if (match) found.set(Number(match[1]), match[2]);
  }
  return found;
}

/** The start time `ps` reports for a running process; recorded with each entry to tell a reused pid apart. */
export function processStart(pid: number): string {
  const started = startTimes([pid]).get(pid);
  if (started === undefined) throw new Error(`browser slots: process ${pid} is not running`);
  return started;
}

/**
 * Whether a `rota worker train` or `rota worker gate` process is an ancestor: then this runner serves a train.
 * `table` is `ps -axo pid=,ppid=,command=` output (read when absent); the walk stops before `stopAt`, so a test can
 * keep its own ancestors (a real train that runs the test) out of the answer.
 */
export function servesTrain(pid: number = process.pid, { table, stopAt }: { table?: string; stopAt?: number } = {}): boolean {
  if (table === undefined) {
    try {
      table = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    } catch {
      return false;
    }
  }
  const parent = new Map<number, { ppid: number; command: string }>();
  for (const line of table.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
    if (match) parent.set(Number(match[1]), { ppid: Number(match[2]), command: match[3] });
  }
  for (let current = parent.get(pid)?.ppid, depth = 0; current !== undefined && current > 1 && current !== stopAt && depth < 64; depth++) {
    const row = parent.get(current);
    if (!row) return false;
    if (/(^|\/)rota worker (train|gate)\b/.test(row.command)) return true;
    current = row.ppid;
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise(done => setTimeout(done, ms));
}

function unique(): string {
  return `${String(Date.now()).padStart(15, '0')}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.json`;
}

interface MutexOwner { pid: number; started: string; token: string }

let ownStart: string | undefined;

/** The owner a mutex file names; undefined while its owner is still writing it, or for an old empty mutex directory. */
function ownerOf(path: string): MutexOwner | undefined {
  try {
    const owner = JSON.parse(readFileSync(path, 'utf8')) as MutexOwner;
    return Number.isSafeInteger(owner.pid) && typeof owner.started === 'string' && typeof owner.token === 'string' ? owner : undefined;
  } catch {
    return undefined;
  }
}

/** The mutex is a file created exclusively, naming its owner; the owner removes it only while it still names it. */
async function withMutex<T>(dir: string, staleMs: number, body: () => T): Promise<T> {
  const mutex = join(dir, 'mutex');
  const token = unique();
  const mine = JSON.stringify({ pid: process.pid, started: ownStart ??= processStart(process.pid), token });
  for (;;) {
    try {
      writeFileSync(mutex, mine, { flag: 'wx' });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      breakStale(mutex, staleMs);
      await sleep(5);
    }
  }
  try {
    return body();
  } finally {
    if (ownerOf(mutex)?.token === token) rmSync(mutex, { force: true });
  }
}

/** Test seams: run between judging the mutex stale and moving it, and between moving it and putting it back. */
export interface BreakHooks { beforeMove?: () => void; beforeRestore?: () => void }

/**
 * Removes a mutex older than `staleMs` whose owner no longer runs (an ownerless one counts by age alone). It moves the
 * mutex aside first: of several waiters that judged it stale, only one rename succeeds.
 */
export function breakStale(mutex: string, staleMs: number, hooks: BreakHooks = {}): void {
  try {
    if (Date.now() - statSync(mutex).mtimeMs <= staleMs) return;
    const judged = ownerOf(mutex);
    if (judged && startTimes([judged.pid]).get(judged.pid) === judged.started) return; // slow, not dead
    hooks.beforeMove?.();
    const aside = `${mutex}.stale-${unique()}`;
    renameSync(mutex, aside);
    hooks.beforeRestore?.();
    const moved = ownerOf(aside);
    const same = moved ? moved.token === judged?.token : judged === undefined && Date.now() - statSync(aside).mtimeMs > staleMs;
    // The rename caught a mutex taken anew since the look: put it back. A hard link never replaces a newer mutex; if one
    // took the path, the moved owner's release finds another token there and leaves it alone.
    if (!same) {
      try { linkSync(aside, mutex); } catch { /* a newer mutex holds the path */ }
    }
    rmSync(aside, { recursive: true, force: true });
  } catch { /* another waiter moved it first, or its owner released it */ }
}

/** Live entries of one directory, oldest name first; entries of ended or reused pids and unreadable files are removed. */
function liveEntries(folder: string): [string, Entry][] {
  const read: [string, Entry | undefined][] = readdirSync(folder).sort().map(name => {
    try {
      const entry = JSON.parse(readFileSync(join(folder, name), 'utf8')) as Entry;
      return [name, Number.isSafeInteger(entry.pid) && typeof entry.started === 'string' ? entry : undefined];
    } catch {
      return [name, undefined];
    }
  });
  const starts = startTimes(read.flatMap(([, entry]) => entry ? [entry.pid] : []));
  const live: [string, Entry][] = [];
  for (const [name, entry] of read) {
    if (entry && starts.get(entry.pid) === entry.started) live.push([name, entry]);
    else rmSync(join(folder, name), { force: true });
  }
  return live;
}

/** Browser workers in use: plain holders, plus each reservation at its size or what its runs hold, whichever is more. */
export function workersInUse(holders: readonly (readonly [string, Entry])[]): number {
  const reserved = new Map<string, { size: number; used: number }>();
  for (const [name, entry] of holders) if (entry.kind === 'reserve') reserved.set(name, { size: entry.tokens, used: 0 });
  let plain = 0;
  for (const [, entry] of holders) {
    if (entry.kind === 'reserve') continue;
    const reservation = entry.reservation === undefined ? undefined : reserved.get(entry.reservation);
    if (reservation) reservation.used += entry.tokens;
    else plain += entry.tokens;
  }
  return [...reserved.values()].reduce((sum, r) => sum + Math.max(r.size, r.used), plain);
}

function describe(entries: readonly (readonly [string, Entry])[]): string {
  return entries.map(([, e]) => `pid ${e.pid} ${e.label} (${e.kind === 'reserve' ? `reserves ${e.tokens}` : e.tokens})`).join(', ') || 'nobody';
}

function folders(dir: string): { holders: string; queue: string } {
  const holders = join(dir, 'holders'), queue = join(dir, 'queue');
  // Again on each use: a temp reaper may clear the pool while a run waits.
  mkdirSync(holders, { recursive: true });
  mkdirSync(queue, { recursive: true });
  return { holders, queue };
}

function releaser(...files: string[]): () => void {
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    process.off('exit', release);
    for (const file of files) {
      try { unlinkSync(file); } catch { /* already gone */ }
    }
  };
  process.on('exit', release);
  return release;
}

/** Waits until `tokens` browser workers fit the budget; resolves to an idempotent release. */
export async function acquireBrowserSlots(tokens: number, options: BrowserSlotOptions): Promise<() => void> {
  const { dir, budget, label = 'run', pollMs = 1_000, noticeMs = 30_000, staleMutexMs = 10_000, log = line => process.stderr.write(`${line}\n`) } = options;
  const wanted = Math.max(1, Math.min(tokens, budget));
  const self: Entry = { pid: process.pid, started: processStart(process.pid), tokens: wanted, label, ...(options.reservation ? { reservation: options.reservation } : {}) };
  const name = unique();
  const { holders, queue } = folders(dir);
  const holderFile = join(holders, name), ticketFile = join(queue, name);
  const dropTicket = releaser(ticketFile); // a waiter that exits gives up its place
  const since = Date.now();
  let lastNotice = -Infinity, waited = false, ticket = false;
  for (;;) {
    folders(dir);
    const blocked = await withMutex(dir, staleMutexMs, () => {
      const live = liveEntries(holders);
      const reserved = self.reservation !== undefined && live.some(([n, e]) => n === self.reservation && e.kind === 'reserve');
      const tickets = liveEntries(queue);
      const fits = (entry: Entry) => workersInUse([...live, [name, entry]]) <= budget;
      // While a train's reservation lives, a waiting run that cannot fit holds nobody back (maintainer's choice, #2767).
      const train = live.some(([, e]) => e.kind === 'reserve');
      const waiting = train ? tickets.filter(([n, e]) => n === name || fits(e)) : tickets;
      // A train's step draws on its reservation and skips the queue; everyone else is served in arrival order.
      const first = reserved || waiting.length === 0 || waiting[0][0] === name;
      const mine: Entry = reserved ? self : { ...self, reservation: undefined };
      if (first && fits(mine)) {
        writeFileSync(holderFile, JSON.stringify(mine));
        if (ticket) rmSync(ticketFile, { force: true });
        return undefined;
      }
      if (!reserved && !ticket) {
        writeFileSync(ticketFile, JSON.stringify(mine));
        ticket = true;
      }
      return { live, ahead: tickets.filter(([n]) => n < name).length };
    });
    if (!blocked) break;
    if (Date.now() - lastNotice >= noticeMs) {
      lastNotice = Date.now();
      waited = true;
      log(`browser slots: waiting for ${wanted} of ${budget} browser workers (WB_BROWSER_WORKERS); held by ${describe(blocked.live)}${blocked.ahead ? `; ${blocked.ahead} run(s) ahead in the queue` : ''}; pool ${dir}`);
    }
    await sleep(pollMs);
  }
  dropTicket();
  if (waited) log(`browser slots: got ${wanted} of ${budget} browser workers after ${Math.round((Date.now() - since) / 1000)} s`);
  return releaser(holderFile);
}

/** Keeps `tokens` browser workers for this process's whole life, without waiting; its runs draw on them by id. */
export async function reserveBrowserSlots(tokens: number, options: Pick<BrowserSlotOptions, 'dir' | 'budget' | 'label' | 'staleMutexMs'>): Promise<{ id: string; release: () => void }> {
  const entry: Entry = { pid: process.pid, started: processStart(process.pid), tokens: Math.max(1, Math.min(tokens, options.budget)), label: options.label ?? 'train', kind: 'reserve' };
  const id = unique();
  const { holders } = folders(options.dir);
  await withMutex(options.dir, options.staleMutexMs ?? 10_000, () => writeFileSync(join(holders, id), JSON.stringify(entry)));
  return { id, release: releaser(join(holders, id)) };
}

/**
 * For the gate and affected-specs runners: when this run serves a train (`always`, a rota train or gate ancestor, or
 * WB_BROWSER_RESERVE=1), reserve its browser workers (PW_WORKERS, default 2) for its whole life and return the
 * environment its Playwright children need to draw on them. Undefined when nothing is reserved.
 */
export async function reserveForTrain(env: Environment, cwd: string, always = false): Promise<Record<string, string> | undefined> {
  if (env.WB_BROWSER_RESERVATION) return undefined; // an outer runner already holds one
  const budget = browserSlotBudget(env);
  if (budget === 0 || !(always || env.WB_BROWSER_RESERVE === '1' || servesTrain())) return undefined;
  const size = env.PW_WORKERS === undefined ? DEFAULT_RESERVATION : Number(env.PW_WORKERS);
  const { id } = await reserveBrowserSlots(Number.isSafeInteger(size) && size > 0 ? size : DEFAULT_RESERVATION, {
    dir: browserSlotDir(env, cwd), budget, label: `train in ${basename(cwd)}`,
  });
  return { WB_BROWSER_RESERVATION: id };
}
