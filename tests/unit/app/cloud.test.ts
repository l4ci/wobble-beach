import { describe, expect, it, vi } from 'vitest';
import { setupCloud, type CloudDeps, type TabCoordinator } from '../../../src/app/cloud';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository } from '../../../src/storage/syncing-repository';
import { newProfileStats } from '../../../src/profile/model';
import { wins } from '../../../src/storage/sync-docs';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { Profile } from '../../../src/config/types';
import type { SyncDoc } from '../../../packages/shared/src/protocol';

function memKv(init: Record<string, string> = {}): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(init));
  return { data, get: k => data.get(k) ?? null, set: (k, v) => { data.set(k, v); }, remove: k => { data.delete(k); } };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const profile = (id: string): Profile => ({
  id, name: id, color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'plain', 'cap'],
});

/** The API: devices by secret, per-device documents with LWW, a call log. */
/** `unknownCode`: answers an unknown bearer like the current server (`unknown-device`); off, like an older server (plain `unauthorized`). */
function fakeServer(unknownCode = false) {
  const devices = new Map<string, Map<string, SyncDoc>>();
  const log: string[] = [];
  let n = 0;
  const f = (async (url: string, init?: RequestInit) => {
    const path = url.replace(/^\/api/, '');
    if (path === '/devices') { log.push('POST /devices'); const secret = `secret-${++n}`; devices.set(secret, new Map()); return json(201, { deviceId: `d${n}`, secret }); }
    const secret = /^Bearer (.+)$/.exec((init?.headers as Record<string, string> | undefined)?.authorization ?? '')?.[1] ?? '';
    const docs = devices.get(secret);
    log.push(`${init?.method ?? 'GET'} /sync${docs ? '' : ' (unknown)'}`);
    if (!docs) return json(401, { error: unknownCode ? 'unknown-device' : 'unauthorized' });
    if (init?.method === 'POST') {
      const accepted: string[] = [], rejected: SyncDoc[] = [];
      for (const d of (JSON.parse(init.body as string) as { docs: SyncDoc[] }).docs) {
        const cur = docs.get(d.key);
        if (!cur || wins(d, cur)) { docs.set(d.key, d); accepted.push(d.key); } else rejected.push(cur);
      }
      return json(200, { accepted, rejected, invalid: [] });
    }
    return json(200, { docs: [], cursor: 0 });
  }) as unknown as typeof fetch;
  const devicesWith = () => [...devices.values()];
  return { f, devices, log, count: (s: string) => log.filter(l => l === s).length, forgetAll: () => devices.clear(), devicesWith };
}

/** Browser tabs over one origin: a single lock, queued owners, storage events to the other tabs. */
function fakeBrowser() {
  const tabs: { run?: () => void; foreign: Array<() => void> }[] = [];
  let owner: number | null = null;
  let storeTail: Promise<unknown> = Promise.resolve();
  const queue: number[] = [];
  const grant = () => { if (owner === null && queue.length) { owner = queue.shift()!; tabs[owner]!.run?.(); } };
  return {
    tab(): TabCoordinator {
      const i = tabs.push({ foreign: [] }) - 1;
      return { whenOwner: run => { tabs[i]!.run = run; queue.push(i); grant(); }, onForeignWrite: fn => { tabs[i]!.foreign.push(fn); },
        exclusive: fn => { const r = storeTail.then(fn); storeTail = r.catch(() => {}); return r; } };
    },
    /** What a `storage` event does: every tab but the writer hears it. */
    emitFrom(writer: number) { tabs.forEach((t, i) => { if (i !== writer) t.foreign.forEach(fn => fn()); }); },
    close(i: number) { if (owner === i) { owner = null; grant(); } },
  };
}

function deps(over: Partial<CloudDeps> = {}): CloudDeps & { timers: Array<() => void> } {
  const timers: Array<() => void> = [];
  const lone = fakeBrowser();
  return {
    origin: '/api', kv: memKv(), fetch: (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch, tabs: lone.tab(),
    clock: () => 1000, schedule: (_ms, fn) => { timers.push(fn); }, onFailing: vi.fn(), timers, ...over,
  };
}
const settle = () => new Promise(r => setTimeout(r, 0));
/** Fire every pending timer once and let the pushes settle. */
async function runTimers(timers: Array<() => void>): Promise<void> {
  for (const fn of timers.splice(0)) { fn(); await settle(); }
}
/** A page over `kv`: the inner repository reads and writes the same store the sync metadata lives in. */
const page = (kv: KeyValueStore) => new MemoryRepository(() => 'id', kv);
const serverDocs = (s: ReturnType<typeof fakeServer>, i = 0) => Object.fromEntries([...s.devicesWith()[i]!].map(([k, d]) => [k, d.body]));

describe('setupCloud', () => {
  it('without cloud config the local repository is used unchanged', async () => {
    const local = page(memKv());
    const c = setupCloud(local, null);
    expect(c.repo).toBe(local);
    await expect(c.start()).resolves.toBeUndefined();
  });
  it('with a config the repository is a SyncingRepository over the local one', () => {
    expect(setupCloud(page(memKv()), deps()).repo).toBeInstanceOf(SyncingRepository);
  });
  it('start never rejects when the network is down', async () => {
    const d = deps();
    const c = setupCloud(page(d.kv), d);
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    await expect(c.start()).resolves.toBeUndefined();
  });
  it('uploads the saved document in full, not a tombstone', async () => {
    const s = fakeServer(); const d = deps({ fetch: s.f });
    const c = setupCloud(page(d.kv), d);
    await c.repo.saveStreak(2, { cur: 4, best: 5 });
    await c.start();
    expect(serverDocs(s)).toEqual({ 'streak:2': { cur: 4, best: 5 } });
  });
  it('migrates what exists locally before the first start: profiles, stats and streaks reach the device', async () => {
    const s = fakeServer(); const kv = memKv(); const inner = page(kv);
    await inner.saveProfiles([profile('p1')], 'p1');
    await inner.saveStats('p1', { ...newProfileStats(), games: 3 });
    await inner.saveStreak(1, { cur: 2, best: 2 });
    const d = deps({ fetch: s.f, kv });
    await setupCloud(inner, d).start();
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['profile:p1', 'stats:p1', 'streak:1']);
  });
  it('reports failing once on a plain 401 (older server, or any 401 that is not an unknown guest device)', async () => {
    const onFailing = vi.fn();
    const f = (async (url: string) => url.endsWith('/devices') ? json(201, { deviceId: 'd', secret: 's' }) : json(401, {})) as unknown as typeof fetch;
    const d = deps({ fetch: f, onFailing });
    const c = setupCloud(page(d.kv), d);
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    await c.start();
    await (c.repo as SyncingRepository).flush();
    expect(onFailing).toHaveBeenCalledTimes(1);
  });
});

describe('a device an older server forgot (plain 401): next boot recovers', () => {
  /**
   * Boot 1 uploads p1 and streak 2; the server then loses the device. Dirty: a save is waiting when the push gets the 401.
   * Clean: nothing is waiting, so the next boot's pull gets the 401. Either way the session ends without a new device.
   */
  async function bootAndForget(dirty: boolean) {
    const s = fakeServer(); const kv = memKv(); const inner = page(kv);
    const d1 = deps({ fetch: s.f, kv });
    const c1 = setupCloud(inner, d1);
    await c1.repo.saveProfiles([profile('p1')], 'p1');
    await c1.repo.saveStreak(2, { cur: 2, best: 2 });
    await c1.start();
    await runTimers(d1.timers);
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['profile:p1', 'streak:2']);
    s.forgetAll();
    let d = d1;
    if (dirty) {
      await c1.repo.saveStreak(1, { cur: 3, best: 3 });
      await runTimers(d1.timers); // the push gets the 401
    } else {
      d = deps({ fetch: s.f, kv });
      await setupCloud(inner, d).start(); // the pull gets the 401
    }
    return { s, kv, inner, d };
  }

  it.each([true, false])('no new device is registered in the same session, retry timer or not (dirty doc: %s)', async dirty => {
    const { s, kv, d } = await bootAndForget(dirty);
    await runTimers(d.timers);
    await runTimers(d.timers);
    expect(s.count('POST /devices')).toBe(1); // only boot 1's
    expect(kv.get('bv.sync.token')).toBeNull();
    expect(d.timers).toHaveLength(0); // nothing keeps knocking
  });

  it.each([true, false])('the next boot registers a device and every local document reaches it (dirty doc: %s)', async dirty => {
    const { s, kv, inner } = await bootAndForget(dirty);
    const d2 = deps({ fetch: s.f, kv });
    await setupCloud(inner, d2).start();
    await runTimers(d2.timers);
    expect(s.count('POST /devices')).toBe(2);
    expect(Object.keys(serverDocs(s)).sort()).toEqual(dirty ? ['profile:p1', 'streak:1', 'streak:2'] : ['profile:p1', 'streak:2']);
    expect(serverDocs(s)['streak:2']).toEqual({ cur: 2, best: 2 });
  });

  it('a token that cannot be removed still blocks a new device for the session', async () => {
    const s = fakeServer(); const kv = memKv(); const inner = page(kv);
    const d = deps({ fetch: s.f, kv });
    const c = setupCloud(inner, d);
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    await c.start();
    s.forgetAll();
    kv.remove = k => { if (k === 'bv.sync.token') throw new Error('denied'); kv.data.delete(k); };
    await c.repo.saveStreak(2, { cur: 2, best: 2 });
    await runTimers(d.timers);
    await runTimers(d.timers);
    expect(s.count('POST /devices')).toBe(1);
  });
});

describe('several tabs over one storage', () => {
  function tabs(n: number, s = fakeServer(), kv = memKv()) {
    const browser = fakeBrowser();
    let now = 1000; // one wall clock for all tabs, moving on, so later saves win against earlier pushes
    const all = Array.from({ length: n }, (_, i) => {
      const d = deps({ fetch: s.f, kv, tabs: browser.tab(), clock: () => (now += 10) });
      return { ...setupCloud(page(kv), d), d, i };
    });
    return { s, kv, browser, all };
  }

  it('first-time registration: two tabs starting together create exactly one device', async () => {
    const { s, all } = tabs(2);
    await all[0]!.repo.saveStreak(2, { cur: 1, best: 1 });
    await all[1]!.repo.saveStreak(1, { cur: 1, best: 1 });
    const started = Promise.all([all[0]!.start(), all[1]!.start()]);
    await settle();
    await runTimers(all[0]!.d.timers);
    expect(s.count('POST /devices')).toBe(1);
    expect(all[1]!.d.timers).toHaveLength(0);
    expect(s.log.filter(l => l.startsWith('POST /sync'))).not.toHaveLength(0);
    void started;
  });

  it('a save in the second tab reaches the server through the owner after the storage event', async () => {
    const { s, browser, all } = tabs(2);
    void all[0]!.start(); void all[1]!.start();
    await settle();
    await all[1]!.repo.saveStreak(0, { cur: 9, best: 9 });
    expect(s.devicesWith()[0]?.has('streak:0') ?? false).toBe(false); // the passive tab pushes nothing itself
    browser.emitFrom(1);
    await settle();
    expect(serverDocs(s)['streak:0']).toEqual({ cur: 9, best: 9 });
    expect(s.count('POST /devices')).toBe(1);
  });

  it('saves of both tabs and the owner\'s acknowledgements do not erase each other\'s marks', async () => {
    const { s, kv, browser, all } = tabs(2);
    void all[0]!.start(); void all[1]!.start();
    await settle();
    await all[0]!.repo.saveStreak(2, { cur: 1, best: 1 });
    await all[1]!.repo.saveStreak(1, { cur: 1, best: 1 });
    await all[0]!.repo.saveStreak(0, { cur: 1, best: 1 });
    browser.emitFrom(1);
    await runTimers(all[0]!.d.timers);
    await settle();
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['streak:0', 'streak:1', 'streak:2']);
    expect(JSON.parse(kv.get('bv.sync')!).keys ?? []).toEqual([]);
  });

  it('profile edits made at the same moment in two tabs both reach the store and the server', async () => {
    const { s, kv, browser, all } = tabs(2);
    await all[0]!.repo.saveProfiles([profile('p1'), profile('p2')], 'p1');
    void all[0]!.start(); void all[1]!.start();
    await settle();
    const [a, b] = [await all[0]!.repo.loadProfiles(), await all[1]!.repo.loadProfiles()];
    const edit = (l: typeof a, id: string) => l.profiles.map(p => (p.id === id ? { ...p, name: `${id}!` } : p));
    const rs = await Promise.all([all[0]!.repo.saveProfiles(edit(a, 'p1'), 'p1'), all[1]!.repo.saveProfiles(edit(b, 'p2'), 'p1')]);
    expect(rs.map(r => r.ok)).toEqual([true, true]);
    expect((JSON.parse(kv.get('bv.identities')!) as Profile[]).map(p => p.name).sort()).toEqual(['p1!', 'p2!']);
    browser.emitFrom(1);
    await runTimers(all[0]!.d.timers); await settle();
    expect((serverDocs(s)['profile:p1'] as Profile).name).toBe('p1!');
    expect((serverDocs(s)['profile:p2'] as Profile).name).toBe('p2!');
  });

  it('a save in the second tab while the owner\'s push is in flight keeps its mark after the acknowledgement', async () => {
    const { s, kv, browser, all } = tabs(2);
    void all[0]!.start(); void all[1]!.start();
    await settle();
    await all[0]!.repo.saveStreak(2, { cur: 1, best: 1 });
    const pushing = runTimers(all[0]!.d.timers); // push of streak:2 starts and is acknowledged
    await all[1]!.repo.saveStreak(1, { cur: 5, best: 5 }); // meanwhile the other tab saves
    await pushing;
    browser.emitFrom(1);
    await runTimers(all[0]!.d.timers); await settle();
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['streak:1', 'streak:2']);
    expect(JSON.parse(kv.get('bv.sync')!).keys ?? []).toEqual([]);
  });

  it('when the owner closes, the next tab takes over from the stored state without a second device or a reseed', async () => {
    const { s, browser, all } = tabs(2);
    await all[0]!.repo.saveStreak(2, { cur: 1, best: 1 });
    void all[0]!.start(); void all[1]!.start();
    await settle(); await runTimers(all[0]!.d.timers); await settle();
    const stamp = s.devicesWith()[0]!.get('streak:2')!.updatedAt;
    await all[1]!.repo.saveStreak(0, { cur: 2, best: 2 }); // while the owner is still there, unnoticed (no event yet)
    browser.close(0);
    await settle(); await runTimers(all[1]!.d.timers); await settle();
    expect(s.count('POST /devices')).toBe(1);
    expect(serverDocs(s)['streak:0']).toEqual({ cur: 2, best: 2 });
    expect(s.devicesWith()[0]!.get('streak:2')!.updatedAt).toBe(stamp);
  });

  it('opening a tab never touches the shared state: only the owner resets a stale one', async () => {
    const stale = '{"keys":["streak:2"],"seeded":true,"cursor":9}';
    const kv = memKv({ 'bv.sync': stale }); // no device secret, as after a 401 or during the first registration
    const { all } = tabs(2, fakeServer(), kv);
    expect(kv.get('bv.sync')).toBe(stale); // set up, not started
    void all[0]!.start(); // the owner resets, then registers a device
    await settle();
    expect(JSON.parse(kv.get('bv.sync')!).cursor).not.toBe(9);
    void all[1]!.start();
    await settle();
    expect(JSON.parse(kv.get('bv.sync')!).seeded).toBe(true); // the queued tab did not reset the owner's state
  });
});

describe('223 account handover guest boundary', () => {
  it('can pause guest cloud before presenting account candidates without discarding local saves', async () => {
    const server = fakeServer(); const d = deps({ fetch: server.f });
    const cloud = setupCloud(page(d.kv), d);
    await cloud.start();
    const pause = (cloud as typeof cloud & { pause?: () => void }).pause;
    expect(typeof pause).toBe('function');
    await pause!();
    const count = server.log.length;
    await cloud.repo.saveStreak(1, { cur: 4, best: 5 });
    await runTimers(d.timers);
    expect(await cloud.repo.loadStreak(1)).toEqual({ cur: 4, best: 5 });
    expect(server.log).toHaveLength(count);
  });
});

describe('223 cross-tab guest ownership fence', () => {
  it('a guest response already in flight cannot overwrite local bytes after another tab holds account linking', async () => {
    const kv = memKv(); const inner = page(kv); await inner.saveProfiles([profile('p')], 'p');
    let resolve!: (value: Response) => void;
    const f = vi.fn<typeof fetch>().mockImplementation(async url => {
      if (String(url).endsWith('/devices')) return json(201, { secret: 'device' });
      return new Promise(done => { resolve = done; });
    });
    const cloud = setupCloud(inner, deps({ kv, fetch: f }));
    const running = cloud.start();
    for (let i = 0; i < 20 && !resolve; i++) await settle();
    kv.set('bv.accounts.v1', JSON.stringify({ version: 1, scope: null, epoch: 0, holdGuest: true, guestLinked: false, accounts: {} }));
    resolve(json(200, { docs: [{ key: 'profile:p', body: { ...profile('p'), name: 'Stale cloud' }, updatedAt: 99999 }], cursor: 2 }));
    await running;
    expect((await inner.loadProfiles()).profiles[0].name).toBe('p');
    expect(f).toHaveBeenCalledTimes(2);
  });
});

describe('223 deleted device cloud stays disabled', () => {
  it('persists typed410 across restart while retaining local progress and the revoked bearer', async () => {
    const kv = memKv({ 'bv.sync.token': 'revoked' }); const inner = page(kv); await inner.saveProfiles([profile('p')], 'p');
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(json(410, { error: 'cloud-deleted' }));
    const d = deps({ kv, fetch }); const first = setupCloud(inner, d); await first.start();
    expect(JSON.parse(kv.get('bv.accounts.v1')!).disabled).toBe(true);
    expect(kv.get('bv.sync.token')).toBe('revoked'); expect((await first.repo.loadProfiles()).profiles[0].name).toBe('p');
    const count = fetch.mock.calls.length;
    const second = setupCloud(page(kv), deps({ kv, fetch })); await second.start(); await runTimers(d.timers);
    expect(fetch).toHaveBeenCalledTimes(count);
    expect(fetch.mock.calls.every(([url]) => !String(url).endsWith('/devices'))).toBe(true);
  });
});

describe('1134 a deletion answer for a scope that has since changed', () => {
  it('does not disable the cloud of the scope that replaced the one the request left with', async () => {
    const kv = memKv({ 'bv.sync.token': 'old' }); const inner = page(kv); await inner.saveProfiles([profile('p')], 'p');
    let answer!: (value: Response) => void;
    const f = vi.fn<typeof fetch>().mockImplementation(() => new Promise(done => { answer = done; }));
    const cloud = setupCloud(inner, deps({ kv, fetch: f }));
    const running = cloud.start();
    for (let i = 0; i < 20 && !answer; i++) await settle();
    kv.set('bv.accounts.v1', JSON.stringify({ version: 1, scope: null, epoch: 1, holdGuest: false, guestLinked: false, accounts: {} }));
    answer(json(410, { error: 'cloud-deleted' }));
    await running;
    expect(JSON.parse(kv.get('bv.accounts.v1')!)).toMatchObject({ epoch: 1, holdGuest: false });
    expect(JSON.parse(kv.get('bv.accounts.v1')!).disabled).not.toBe(true);
  });
});

describe('880 a device the server expired because it never synced', () => {
  const localKeys = (kv: ReturnType<typeof memKv>) => Object.fromEntries([...kv.data].filter(([k]) => /^bv\.(identities|activeProfile|stats\.|streak\.)/.test(k)));

  it('keeps the local profile and stats, and the next boot registers a new device and pushes what was waiting', async () => {
    const s = fakeServer(); const kv = memKv(); const inner = page(kv);
    // Boot 1: the device is registered, but there is nothing to sync yet.
    const d1 = deps({ fetch: s.f, kv });
    await setupCloud(inner, d1).start();
    expect(s.count('POST /devices')).toBe(1);
    expect(serverDocs(s)).toEqual({});
    // The server expires the unused device (30 days later). Meanwhile the player plays on, offline for the server.
    s.forgetAll();
    const d2 = deps({ fetch: s.f, kv });
    const c2 = setupCloud(inner, d2);
    await c2.repo.saveProfiles([profile('p1')], 'p1');
    await c2.repo.saveStats('p1', { ...newProfileStats(), games: 4 });
    await c2.start();
    await runTimers(d2.timers);
    const before = localKeys(kv);
    expect(Object.keys(before).length).toBeGreaterThan(0);
    expect(kv.get('bv.sync.token')).toBeNull(); // the 401 dropped the secret; no device is registered mid-session
    expect(s.count('POST /devices')).toBe(1);
    expect(localKeys(kv)).toEqual(before);
    // Next page load: a new device, and the documents that waited reach it.
    const d3 = deps({ fetch: s.f, kv });
    const c3 = setupCloud(inner, d3);
    await c3.start();
    await runTimers(d3.timers);
    expect(s.count('POST /devices')).toBe(2);
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['profile:p1', 'stats:p1']);
    expect(localKeys(kv)).toEqual(before);
    expect((await c3.repo.loadProfiles()).profiles.map(p => p.id)).toEqual(['p1']);
    expect((await c3.repo.loadStats('p1'))?.games).toBe(4);
  });
});

describe('880 the server forgot a guest device (unknown-device)', () => {
  const localKeys = (kv: ReturnType<typeof memKv>) => Object.fromEntries([...kv.data].filter(([k]) => /^bv\.(identities|activeProfile|stats\.|streak\.)/.test(k)));
  async function booted(onFailing = vi.fn()) {
    const s = fakeServer(true); const kv = memKv(); const inner = page(kv);
    const d = deps({ fetch: s.f, kv, onFailing });
    const c = setupCloud(inner, d);
    await c.repo.saveProfiles([profile('p1')], 'p1');
    await c.repo.saveStats('p1', { ...newProfileStats(), games: 4 });
    await c.start(); await runTimers(d.timers);
    return { s, kv, inner, d, c, onFailing };
  }

  it('registers a new device in the same session, pushes the waiting documents and shows no message', async () => {
    const { s, kv, d, c, onFailing } = await booted();
    expect(s.count('POST /devices')).toBe(1);
    const before = localKeys(kv);
    s.forgetAll();
    await c.repo.saveStreak(1, { cur: 3, best: 3 }); // waiting in the outbox when the push gets the 401
    await runTimers(d.timers); await settle(); await runTimers(d.timers);
    expect(s.count('POST /devices')).toBe(2);
    expect(kv.get('bv.sync.token')).toBe('secret-2');
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['profile:p1', 'stats:p1', 'streak:1']);
    expect(onFailing).not.toHaveBeenCalled();
    for (const [k, v] of Object.entries(before)) expect(kv.get(k)).toBe(v); // local data untouched by the new device
    expect((await c.repo.loadStats('p1'))?.games).toBe(4);
    expect((await c.repo.loadProfiles()).profiles.map(p => p.id)).toEqual(['p1']);
  });

  it('recovers when the first request of the session is the pull (nothing waiting)', async () => {
    const { s, kv, inner, onFailing } = await booted();
    s.forgetAll();
    const d2 = deps({ fetch: s.f, kv, onFailing });
    await setupCloud(inner, d2).start(); await runTimers(d2.timers);
    expect(s.count('POST /devices')).toBe(2);
    expect(Object.keys(serverDocs(s)).sort()).toEqual(['profile:p1', 'stats:p1']);
    expect(onFailing).not.toHaveBeenCalled();
  });

  it('a server that keeps answering 401 causes one registration, then the old behaviour (message, no loop)', async () => {
    const { s, d, c, onFailing } = await booted();
    s.forgetAll();
    const registered = s.f; // every new device is forgotten at once: the server keeps answering 401
    const f = (async (url: string, init?: RequestInit) => { const r = await registered(url, init); if (url.endsWith('/devices')) s.forgetAll(); return r; }) as unknown as typeof fetch;
    d.fetch = f;
    await c.repo.saveStreak(1, { cur: 3, best: 3 });
    for (let i = 0; i < 6; i++) { await runTimers(d.timers); await settle(); }
    await c.repo.saveStreak(1, { cur: 4, best: 4 }); await runTimers(d.timers); await settle();
    expect(s.count('POST /devices')).toBe(2); // boot + one recovery
    expect(onFailing).toHaveBeenCalledTimes(1);
    expect(d.timers).toHaveLength(0);
  });
});
