import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository, TransportError, type SyncStatus, type SyncTransport } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { docHash } from '../../../src/storage/sync-core';
import { wins } from '../../../src/storage/sync-docs';
import { newProfileStats } from '../../../src/profile/model';
import { seededRng, type Rng } from '../../../src/sim/rng';
import type { Profile } from '../../../src/config/types';
import type { DocKey, SyncDoc } from '../../../packages/shared/src/protocol';
import { FakeEnv, MemoryTransport, netError } from './memory-transport';

/**
 * Property test: two tabs over one storage, one server, random interleavings. After quiescence the layer has to
 * converge and keep its safety rules. A failure prints the seed: `SEEDS=<n>:<n+1> pnpm vitest run syncing-convergence`.
 */

const SEEDS = (() => {
  const m = /^(\d+):(\d+)$/.exec(process.env.SEEDS ?? '');
  return m ? { from: Number(m[1]), to: Number(m[2]) } : { from: 1, to: 401 };
})();
const PIDS = ['p1', 'p2', 'p3'];
const LEVELS = [0, 1, 2];
const JOINS = ['a', 'b', 'c', 'd', 'e', 'f'];

const profile = (id: string, name = id): Profile => ({
  id, name, color: 'Orange', device: 'auto', ball: 'ball:white', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'cap', 'ball:white'],
});

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.floor(rng.next() * xs.length)]!;
const int = (rng: Rng, lo: number, hi: number): number => lo + Math.floor(rng.next() * (hi - lo + 1));
const subset = (rng: Rng): string[] => JOINS.filter(() => rng.next() < 0.35);

/** A transport view of one tab: records who pushed while that tab was suspended. */
class TabTransport implements SyncTransport {
  suspendedPushes = 0;
  suspended = false;
  constructor(private readonly shared: MemoryTransport) {}
  push(docs: SyncDoc[]) { if (this.suspended) this.suspendedPushes++; return this.shared.push(docs); }
  pull(since: number) { return this.shared.pull(since); }
}

interface Tab {
  env: FakeEnv; inner: MemoryRepository; repo: SyncingRepository; view: TabTransport;
  suspended: boolean; statuses: SyncStatus[]; innerWritesAtSuspend: number;
}

async function run(seed: number): Promise<void> {
  const rng = seededRng(seed);
  const m = new Map<string, string>();
  let broken = false;
  const kv: KeyValueStore = {
    get: k => { if (broken) throw new Error('io'); return m.get(k) ?? null; },
    set: (k, v) => { if (broken) throw new Error('quota'); m.set(k, v); },
    remove: k => { m.delete(k); },
  };
  const transport = new MemoryTransport();
  let tail: Promise<unknown> = Promise.resolve();
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const r = tail.then(fn); tail = r.catch(() => {}); return r; };
  let T = 1000;

  const makeTab = (): Tab => {
    const env = new FakeEnv(); env.now = T;
    const inner = new MemoryRepository(() => 'id1', kv);
    const view = new TabTransport(transport);
    const statuses: SyncStatus[] = [];
    const tab: Tab = { env, inner, view, repo: null as never, suspended: false, statuses, innerWritesAtSuspend: 0 };
    for (const name of ['saveProfiles', 'saveStats', 'saveStreak', 'deleteStats'] as const) {
      const orig = (inner[name] as (...a: never[]) => Promise<unknown>).bind(inner);
      (inner as unknown as Record<string, unknown>)[name] = (...a: never[]) => { if (tab.suspended) tab.innerWritesAtSuspend++; return orig(...a); };
    }
    // Every tab takes the one shared lock, as production does (`browserTabs().exclusive`, one Web Lock per origin).
    tab.repo = new SyncingRepository(inner, kv, view, { clock: env.clock, schedule: env.schedule, exclusive }, s => statuses.push(s));
    return tab;
  };
  // Suspended tabs get no user saves, so every inner write they make after the suspension is an adoption.
  const tabs: [Tab, Tab] = [makeTab(), makeTab()];
  const logs: SyncStatus[][] = [tabs[0].statuses, tabs[1].statuses]; // every instance's log; a reload starts a new one
  let owner = 0;
  tabs[1].repo.pause();

  const trace: string[] = [];
  const serverVersions = new Map<DocKey, number>();
  const checkServer = (): void => {
    for (const [k, d] of transport.server) {
      expect(d.updatedAt, `server updatedAt of ${k} decreased`).toBeGreaterThanOrEqual(serverVersions.get(k) ?? -Infinity);
      serverVersions.set(k, d.updatedAt);
    }
    for (const p of transport.pushes.flat()) if (p.body !== null) expect(p.updatedAt, `non-null body of ${p.key} pushed at 0`).toBeGreaterThan(0);
  };

  const profilesOf = async (t: Tab) => (await t.repo.loadProfiles()).profiles;
  // The last operation per key (a delete or a write), taken only from saves that reported ok. A third device's write
  // counts as an operation too. A local delete is stamped strictly after the version it replaces (whatever this storage
  // knew of the key: the other tab's write in the same millisecond, an adopted document from a clock ahead), so it beats
  // that version. A third-device write the tabs never saw is compared with the delete's actual version: last-write-wins,
  // with a tie going to the document (`wins`), so that document stays if stamped at or after it. After quiescence a key
  // whose last operation was a delete must not be live.
  const lastOp = new Map<DocKey, 'delete' | 'write'>();
  const thirdAt = new Map<DocKey, number>();
  const stampOf = (key: DocKey): { t: number; h: string } | undefined => (JSON.parse(m.get('bv.sync') ?? '{}') as { stamps?: Record<string, { t: number; h: string }> }).stamps?.[key];
  const note = (key: DocKey, op: 'delete' | 'write', r: { ok: boolean }): void => {
    if (!r.ok) return;
    if (op === 'delete') {
      const s = stampOf(key);
      if ((thirdAt.get(key) ?? -Infinity) >= (s?.h === 'del' ? s.t : T)) return;
    }
    lastOp.set(key, op);
  };
  const save = async (t: Tab): Promise<void> => {
    // Half the writes share the clock reading of the previous one, possibly the other tab's: a write must still land after
    // the version it replaces (a tie between a tombstone and a document would go to the document).
    if (rng.next() < 0.5) T++;
    for (const x of tabs) x.env.now = T;
    const kind = rng.next();
    if (kind < 0.25) {
      const list = await profilesOf(t);
      const id = pick(rng, PIDS);
      const name = `n${int(rng, 0, 9)}`;
      const next = list.some(p => p.id === id) ? list.map(p => (p.id === id ? profile(id, name) : p)) : [...list, profile(id, name)];
      trace.push(`saveProfiles ${id} ${name}`);
      note(`profile:${id}`, 'write', await t.repo.saveProfiles(next, next[0]!.id));
    } else if (kind < 0.30) { // drop one profile from the list (the list never gets empty)
      const list = await profilesOf(t);
      if (list.length < 2) return;
      const id = pick(rng, list).id;
      const next = list.filter(p => p.id !== id);
      trace.push(`removeProfile ${id}`);
      note(`profile:${id}`, 'delete', await t.repo.saveProfiles(next, next[0]!.id));
    } else if (kind < 0.62) {
      const id = pick(rng, PIDS), games = int(rng, 0, 50), joins = subset(rng);
      trace.push(`saveStats ${id} games=${games} joins=${joins}`);
      note(`stats:${id}`, 'write', await t.repo.saveStats(id, { ...newProfileStats(), games, linkJoins: joins }));
    } else if (kind < 0.70) {
      const id = pick(rng, PIDS);
      trace.push(`deleteStats ${id}`);
      note(`stats:${id}`, 'delete', await t.repo.deleteStats(id));
    } else {
      const level = pick(rng, LEVELS), cur = int(rng, 0, 9);
      trace.push(`saveStreak ${level} ${cur}`);
      note(`streak:${level}`, 'write', await t.repo.saveStreak(level, { cur, best: cur + int(rng, 0, 3) }));
    }
  };

  const thirdDevice = (): void => {
    const key = pick(rng, ['profile:' + pick(rng, PIDS), 'stats:' + pick(rng, PIDS), 'streak:' + pick(rng, LEVELS)]) as DocKey;
    const body = key.startsWith('profile') ? profile(key.slice(8), `x${int(rng, 0, 9)}`)
      : key.startsWith('stats') ? { ...newProfileStats(), games: int(rng, 0, 50), linkJoins: subset(rng) }
        : { cur: int(rng, 0, 9), best: int(rng, 9, 12) };
    const doc: SyncDoc = { key, body, updatedAt: Math.max(1, T + int(rng, -300, 1500)) };
    const cur = transport.server.get(key);
    trace.push(`third ${key} @${doc.updatedAt}`);
    if (!cur || wins(doc, cur)) { transport.put(doc); lastOp.set(key, 'write'); thirdAt.set(key, doc.updatedAt); } // the server's own last-write-wins
  };

  const reload = async (i: number): Promise<void> => {
    await tabs[i].repo.quiesce();
    const next = makeTab();
    next.suspended = tabs[i].suspended; next.view.suspended = next.suspended;
    tabs[i] = next; logs.push(next.statuses);
    if (next.suspended) { next.repo.suspend(); return; }
    if (i === owner) { await next.repo.resume(); await next.repo.start(); } else next.repo.pause();
  };

  const suspend = (t: Tab): void => { if (t.suspended) return; t.suspended = true; t.view.suspended = true; t.innerWritesAtSuspend = 0; t.repo.suspend(); };

  const step = async (): Promise<void> => {
    T += int(rng, 1, 400);
    for (const t of tabs) t.env.now = T;
    const i = rng.next() < 0.5 ? 0 : 1, t = tabs[i]!, other = tabs[1 - i]!;
    const r = rng.next();
    if (r < 0.28) { if (!t.suspended) { trace.push(`save@${i}`); await save(t); } }
    else if (r < 0.34) { // another tab writes, the owner is told
      if (!other.suspended) { trace.push(`foreign save@${1 - i} + refresh@${owner}`); await save(other); }
      await tabs[owner]!.repo.refresh();
    }
    else if (r < 0.40) { // ownership handover
      const to = 1 - owner;
      trace.push(`handover ${owner}->${to}`);
      tabs[owner]!.repo.pause();
      owner = to;
      await tabs[owner]!.repo.resume();
      await tabs[owner]!.repo.start();
    }
    else if (r < 0.50) { const w = tabs[int(rng, 0, 1)]!; if (w.env.timers.length) { trace.push('fire timer'); await w.env.fire(); } }
    else if (r < 0.58) { trace.push(`flush@${i}`); await t.repo.flush(); }
    else if (r < 0.64) {
      const f = rng.next();
      trace.push(`failure ${f.toFixed(2)}`);
      transport.failWith = f < 0.3 ? netError() : f < 0.5 ? new TransportError('unauth', 401) : f < 0.7 ? new TransportError('large', 413) : null;
      transport.pullFailWith = f > 0.85 ? netError() : null;
    }
    else if (r < 0.76) { // something happens while a request is out: a save of either tab, a third device
      const what = rng.next(), j = int(rng, 0, 1), onPull = rng.next() < 0.3;
      trace.push(`mid-${onPull ? 'pull' : 'push'} ${what < 0.5 ? `save@${j}` : what < 0.85 ? 'third' : `suspend@${j}`}`);
      const hook = async (): Promise<void> => {
        if (onPull) transport.duringPull = null; else transport.duringPush = null;
        if (what < 0.5) { if (!tabs[j]!.suspended) await save(tabs[j]!); }
        else if (what < 0.85) thirdDevice();
        else suspend(tabs[j]!); // the 410 of a request that is out
      };
      if (onPull) transport.duringPull = hook; else transport.duringPush = hook;
    }
    else if (r < 0.78) { trace.push(`suspend@${i}`); await t.repo.quiesce(); suspend(t); }
    else if (r < 0.83) { trace.push(`kv broken during save@${i}`); broken = true; try { if (!t.suspended) await save(t); } catch { /* a refused write */ } finally { broken = false; } }
    else if (r < 0.87) { trace.push(`kv broken during flush@${i}`); broken = true; try { await t.repo.flush(); } finally { broken = false; } }
    else if (r < 0.92) { trace.push(`reload@${i}`); await reload(i); }
    else { thirdDevice(); }
    checkServer();
  };

  const body = async (): Promise<void> => {
    await tabs[owner]!.repo.resume();
    await tabs[owner]!.repo.start();
    const steps = int(rng, 15, 60);
    for (let n = 0; n < steps; n++) await step();

    // Quiescence: failures off, a live owner, a fresh boot (seed, pull, push) and a flush, until nothing changes.
    transport.failWith = null; transport.pullFailWith = null; transport.duringPush = null; transport.duringPull = null; broken = false;
    for (const t of tabs) await t.repo.quiesce();
    for (const t of tabs) expect(t.view.suspendedPushes, 'a suspended tab pushed').toBe(0);
    for (const t of tabs) if (t.suspended) expect(t.innerWritesAtSuspend, 'a suspended tab adopted a document').toBe(0);
    const live = [0, 1].filter(i => !tabs[i]!.suspended);
    if (live.length === 0) return;
    owner = live.includes(owner) ? owner : live[0]!;
    trace.push(`quiesce, owner ${owner}`);
    for (let round = 0; round < 4; round++) {
      const before = JSON.stringify([...transport.server]) + (m.get('bv.sync') ?? '');
      await reload(owner); // resume, start (seed, pull, push)
      await tabs[owner]!.repo.flush();
      await tabs[owner]!.repo.quiesce();
      if (before === JSON.stringify([...transport.server]) + (m.get('bv.sync') ?? '') && round > 0) break;
    }
    checkServer();

    const sync = JSON.parse(m.get('bv.sync') ?? '{}') as { keys?: string[]; stamps?: Record<string, { pending?: boolean }> };
    expect(sync.keys ?? [], 'marks left in the outbox').toEqual([]);
    expect(Object.entries(sync.stamps ?? {}).filter(([, s]) => s.pending).map(([k]) => k), 'pending stamps left').toEqual([]);

    // Local documents against the server, per key, normalised like a push (docHash); a default local body is "absent".
    const local = new Map<DocKey, unknown>();
    const reader = tabs[owner]!;
    const ps = (await reader.inner.loadProfiles()).profiles;
    for (const p of ps) local.set(`profile:${p.id}` as DocKey, p);
    for (const id of PIDS) local.set(`stats:${id}` as DocKey, await reader.inner.loadStats(id));
    for (const l of LEVELS) local.set(`streak:${l}` as DocKey, await reader.inner.loadStreak(l));
    const absent = (k: DocKey, v: unknown): boolean => k.startsWith('stats:') ? docHash(k, v) === docHash(k, newProfileStats()) : k.startsWith('streak:') ? docHash(k, v) === docHash(k, { cur: 0, best: 0 }) : false;
    for (const [k, d] of transport.server) {
      if (d.body === null) continue;
      expect(local.has(k), `${k} on the server but not local`).toBe(true);
      expect(docHash(k, local.get(k)), `${k} differs between local and server`).toBe(docHash(k, d.body));
    }
    for (const [k, v] of local) if (!transport.server.has(k)) expect(absent(k, v), `${k} is local only`).toBe(true);
    for (const [k, op] of lastOp) if (op === 'delete') expect(transport.server.get(k)?.body ?? null, `${k} deleted locally but live on the server`).toBeNull();

    for (const i of live) {
      const t = tabs[i]!;
      const got = { ps: (await t.inner.loadProfiles()), st: await Promise.all(PIDS.map(id => t.inner.loadStats(id))), sk: await Promise.all(LEVELS.map(l => t.inner.loadStreak(l))) };
      const ref = tabs[owner]!;
      expect(got, 'tabs load different documents').toEqual({ ps: await ref.inner.loadProfiles(), st: await Promise.all(PIDS.map(id => ref.inner.loadStats(id))), sk: await Promise.all(LEVELS.map(l => ref.inner.loadStreak(l))) });
    }
    for (const log of logs) log.forEach((s, n) => expect(s.kind, `status ${n} of ${log.map(x => x.kind)}`).toBe(n % 2 === 0 ? 'failing' : 'ok'));
  };

  try { await body(); } catch (e) {
    throw new Error(`seed ${seed}: ${(e as Error).message}\n  steps: ${trace.join(' | ')}`, { cause: e });
  }
}

describe('SyncingRepository two-tab convergence', () => {
  it(`converges and keeps its safety rules over seeds ${SEEDS.from}..${SEEDS.to - 1}`, async () => {
    for (let seed = SEEDS.from; seed < SEEDS.to; seed++) await run(seed);
  }, 60_000);
});
