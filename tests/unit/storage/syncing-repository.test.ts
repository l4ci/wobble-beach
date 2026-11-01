import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository, TransportError, type SyncStatus } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { newProfileStats } from '../../../src/profile/model';
import type { Profile } from '../../../src/storage/types';
import { FakeEnv, MemoryTransport, netError } from './memory-transport';
import { repositoryContract } from './repository-contract';

const gid = () => 'id1';
const profile = (id: string, name = id): Profile => ({
  id, name, color: 'Orange', device: 'auto', ball: 0, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'plain', 'cap'],
});
const mapKv = (m = new Map<string, string>()): KeyValueStore & { m: Map<string, string> } =>
  ({ m, get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: k => { m.delete(k); } });

function setup(opts: { meta?: ReturnType<typeof mapKv>; inner?: MemoryRepository } = {}) {
  const meta = opts.meta ?? mapKv();
  const inner = opts.inner ?? new MemoryRepository(gid);
  const transport = new MemoryTransport();
  const env = new FakeEnv();
  const statuses: SyncStatus[] = [];
  const repo = new SyncingRepository(inner, meta, transport, env, s => statuses.push(s));
  const restart = () => new SyncingRepository(inner, meta, transport, env, s => statuses.push(s));
  const dirty = () => Object.keys(JSON.parse(meta.m.get('bv.sync') ?? '{"dirty":{}}').dirty).sort();
  return { repo, inner, meta, transport, env, statuses, restart, dirty };
}

repositoryContract('SyncingRepository', s => new SyncingRepository(
  new MemoryRepository(gid, { get: k => s.getItem(k), set: (k, v) => s.setItem(k, v), remove: k => s.removeItem(k) }),
  mapKv(), new MemoryTransport(), new FakeEnv(),
));

describe('SyncingRepository outbox', () => {
  it('marks a saved streak dirty in bv.sync with the injected clock and pushes its current content', async () => {
    const { repo, meta, transport, env } = setup();
    await repo.saveStreak(2, { cur: 1, best: 3 });
    expect(JSON.parse(meta.m.get('bv.sync')!).dirty['streak:2'].t).toBe(env.now);
    await repo.flush();
    expect(transport.pushes).toEqual([[{ key: 'streak:2', body: { cur: 1, best: 3 }, updatedAt: env.now }]]);
  });

  it('outbox survives a restart', async () => {
    const { repo, restart, transport, dirty } = setup();
    transport.failWith = netError();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    expect(dirty()).toEqual(['streak:2']);
    transport.failWith = null;
    const again = restart();
    await again.flush();
    expect([...transport.server.keys()]).toEqual(['streak:2']);
    expect(dirty()).toEqual([]);
  });

  it('pushes the content read at push time, one document per key', async () => {
    const { repo, transport, env } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    env.now = 2000;
    await repo.saveStreak(2, { cur: 4, best: 4 });
    await repo.flush();
    expect(transport.pushes).toHaveLength(1);
    expect(transport.pushes[0]).toEqual([{ key: 'streak:2', body: { cur: 4, best: 4 }, updatedAt: 2000 }]);
  });

  it('keeps a key dirty when it is written again during the request and pushes it again', async () => {
    const { repo, transport, env, dirty } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    let once = true;
    transport.duringPush = async () => { if (once) { once = false; env.now = 5000; await repo.saveStreak(2, { cur: 9, best: 9 }); } };
    await repo.flush();
    expect(transport.pushes.map(p => p[0].body)).toEqual([{ cur: 1, best: 1 }, { cur: 9, best: 9 }]);
    expect(dirty()).toEqual([]);
  });

  it('does not mark anything dirty when the local write fails', async () => {
    const s = new Map<string, string>();
    const inner = new MemoryRepository(gid, { get: k => s.get(k) ?? null, set: () => { throw new Error('quota'); }, remove: () => {} });
    const { repo, meta } = setup({ inner });
    expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual({ ok: false, reason: 'local' });
    expect(meta.m.has('bv.sync')).toBe(false);
  });

  it('settings and tour players stay local', async () => {
    const { repo, meta } = setup();
    await repo.saveSettings((await repo.loadSettings()) ?? (await import('../../../src/storage/settings-codec')).defaultSettings(), []);
    expect(meta.m.has('bv.sync')).toBe(false);
  });

  it('keeps the dirty set in memory when bv.sync cannot be written', async () => {
    const meta = mapKv(); meta.set = () => { throw new Error('quota'); };
    const { repo, transport } = setup({ meta });
    expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual({ ok: true });
    await repo.flush();
    expect([...transport.server.keys()]).toEqual(['streak:2']);
  });

  it('ignores a corrupt bv.sync', async () => {
    const meta = mapKv(); meta.m.set('bv.sync', '{nope');
    const { repo, transport } = setup({ meta });
    await repo.flush();
    expect(transport.pushes).toEqual([]);
  });
});

describe('SyncingRepository profiles and stats', () => {
  it('derives upserts and tombstones from the diff to the last list', async () => {
    const { repo, transport, dirty } = setup();
    await repo.saveProfiles([profile('a'), profile('b')], 'a');
    expect(dirty()).toEqual(['profile:a', 'profile:b']);
    await repo.flush();
    await repo.saveProfiles([profile('a'), profile('b')], 'b'); // unchanged list, only the active id moved
    expect(dirty()).toEqual([]);
    await repo.saveProfiles([profile('a', 'renamed')], 'a');
    expect(dirty()).toEqual(['profile:a', 'profile:b']);
    await repo.flush();
    expect(transport.server.get('profile:b')!.body).toBeNull();
    expect((transport.server.get('profile:a')!.body as Profile).name).toBe('renamed');
  });

  it('a boot-style save of the loaded list marks nothing', async () => {
    const inner = new MemoryRepository(gid);
    await inner.saveProfiles([profile('a')], 'a');
    const { repo, meta } = setup({ inner });
    const { profiles, activeId } = await repo.loadProfiles();
    await repo.saveProfiles(profiles, activeId);
    expect(meta.m.has('bv.sync')).toBe(false);
  });

  it('first save diffs against what the inner store already holds', async () => {
    const inner = new MemoryRepository(gid);
    await inner.saveProfiles([profile('a'), profile('b')], 'a');
    const { repo, dirty } = setup({ inner });
    await repo.saveProfiles([profile('a')], 'a');
    expect(dirty()).toEqual(['profile:b']);
  });

  it('deleteStats becomes a tombstone, a later saveStats a live document again', async () => {
    const { repo, transport, env } = setup();
    await repo.saveStats('p', newProfileStats());
    await repo.flush();
    env.now = 3000;
    await repo.deleteStats('p');
    await repo.flush();
    expect(transport.server.get('stats:p')).toEqual({ key: 'stats:p', body: null, updatedAt: 3000 });
    env.now = 4000;
    await repo.saveStats('p', { ...newProfileStats(), games: 2 });
    await repo.flush();
    expect((transport.server.get('stats:p')!.body as { games: number }).games).toBe(2);
  });
});

describe('SyncingRepository rejected documents', () => {
  it('adopts the server version locally and clears the key', async () => {
    const { repo, inner, transport, dirty } = setup();
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 7, best: 8 }, updatedAt: 99999 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    expect(await inner.loadStreak(2)).toEqual({ cur: 7, best: 8 });
    expect(dirty()).toEqual([]);
  });

  it('adopts a profile tombstone and an updated profile', async () => {
    const { repo, inner, transport } = setup();
    await repo.saveProfiles([profile('a'), profile('b')], 'a');
    transport.server.set('profile:a', { key: 'profile:a', body: null, updatedAt: 99999 });
    transport.server.set('profile:b', { key: 'profile:b', body: profile('b', 'remote'), updatedAt: 99999 });
    await repo.flush();
    const { profiles, activeId } = await inner.loadProfiles();
    expect(profiles.map(p => `${p.id}:${p.name}`)).toEqual(['b:remote']);
    expect(activeId).not.toBe('a');
  });

  it('does not overwrite a newer local write made while the push was in flight', async () => {
    const { repo, inner, transport, env } = setup();
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 7, best: 8 }, updatedAt: 3000 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    let once = true;
    transport.duringPush = async () => { if (once) { once = false; env.now = 9000; await repo.saveStreak(2, { cur: 5, best: 5 }); } };
    await repo.flush();
    expect(await inner.loadStreak(2)).toEqual({ cur: 5, best: 5 });
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 5, best: 5 });
  });
});

describe('SyncingRepository scheduling and backoff', () => {
  it('a save schedules one push; firing it sends the dirty documents', async () => {
    const { repo, env, transport } = setup();
    await repo.saveStreak(1, { cur: 1, best: 1 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    expect(env.timers).toHaveLength(1);
    await env.fire();
    expect(transport.pushes).toHaveLength(1);
    expect(transport.pushes[0].map(d => d.key)).toEqual(['streak:1', 'streak:2']);
    expect(env.timers).toHaveLength(0);
  });

  it('backs off 1 s, 2 s, 4 s … capped at 5 min, and resets after a success', async () => {
    const { repo, env, transport } = setup();
    transport.failWith = netError();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await env.fire(); // batching delay, first failure
    const delays: number[] = [];
    for (let i = 0; i < 11; i++) delays.push(await env.fire());
    expect(delays).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 64000, 128000, 256000, 300000, 300000]);
    transport.failWith = null;
    await env.fire();
    expect(transport.server.has('streak:2')).toBe(true);
    expect(env.timers).toHaveLength(0);
    transport.failWith = netError();
    await repo.saveStreak(2, { cur: 2, best: 2 });
    await env.fire();
    expect(await env.fire()).toBe(1000);
  });

  it('reports failing once after 5 consecutive failures and ok on recovery', async () => {
    const { repo, env, transport, statuses } = setup();
    transport.failWith = netError();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    for (let i = 0; i < 4; i++) await env.fire();
    expect(statuses).toEqual([]);
    for (let i = 0; i < 4; i++) await env.fire();
    expect(statuses).toEqual([{ kind: 'failing' }]);
    transport.failWith = null;
    await env.fire();
    expect(statuses).toEqual([{ kind: 'failing' }, { kind: 'ok' }]);
  });

  it.each([401, 413])('reports failing immediately on %i and keeps the outbox', async status => {
    const { repo, transport, statuses, dirty } = setup();
    transport.failWith = new TransportError('x', status);
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    await repo.flush();
    expect(statuses).toEqual([{ kind: 'failing' }]);
    expect(dirty()).toEqual(['streak:2']);
  });

  it('flush never throws, even for a non-transport error', async () => {
    const { repo, transport, dirty } = setup();
    transport.failWith = new Error('boom');
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await expect(repo.flush()).resolves.toBeUndefined();
    expect(dirty()).toEqual(['streak:2']);
  });

  it('concurrent flushes share one request', async () => {
    const { repo, transport } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await Promise.all([repo.flush(), repo.flush()]);
    expect(transport.pushes).toHaveLength(1);
  });
});
