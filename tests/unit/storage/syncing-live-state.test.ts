import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository, TransportError } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { Profile } from '../../../src/config/types';
import { FakeEnv, MemoryTransport } from './memory-transport';

const profile = (id: string, name = id): Profile => ({
  id, name, color: 'Orange', device: 'auto', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'plain', 'cap'],
});
const mapKv = (m = new Map<string, string>()): KeyValueStore & { m: Map<string, string> } =>
  ({ m, get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: k => { m.delete(k); } });

function setup() {
  const meta = mapKv();
  const inner = new MemoryRepository(() => 'id', meta);
  const transport = new MemoryTransport();
  const env = new FakeEnv();
  const make = () => new SyncingRepository(inner, meta, transport, env);
  return { meta, inner, transport, env, make, repo: make() };
}
const stored = async (inner: MemoryRepository) => (await inner.loadProfiles()).profiles.map(p => `${p.id}:${p.name}`);

describe('whole-list profile saves after the stored list moved (stale live snapshot)', () => {
  it('pull adoption: a remote profile added after the snapshot survives an unrelated local save', async () => {
    const { repo, inner, transport, env } = setup();
    await repo.saveProfiles([profile('p1')], 'p1');
    await repo.flush();
    const snapshot = (await repo.loadProfiles()).profiles; // the live list, loaded before start()
    transport.put({ key: 'profile:p2', body: profile('p2'), updatedAt: 5000 });
    await repo.start();
    expect(await stored(inner)).toEqual(['p1:p1', 'p2:p2']);
    await repo.saveProfiles([{ ...snapshot[0], name: 'renamed' }], 'p1'); // unrelated edit from the stale list
    expect(await stored(inner)).toEqual(['p1:renamed', 'p2:p2']);
    env.now = 9000;
    await repo.flush();
    expect(transport.server.get('profile:p2')!.body).toEqual(expect.objectContaining({ id: 'p2' }));
  });

  it('pull adoption: a remote edit and a remote tombstone survive an unrelated local save', async () => {
    const { repo, inner, transport } = setup();
    await repo.saveProfiles([profile('p1'), profile('p2'), profile('p3')], 'p1');
    await repo.flush();
    const snapshot = (await repo.loadProfiles()).profiles;
    transport.put({ key: 'profile:p2', body: profile('p2', 'remote'), updatedAt: 5000 });
    transport.put({ key: 'profile:p3', body: null, updatedAt: 5000 });
    await repo.start();
    await repo.saveProfiles([{ ...snapshot[0], name: 'mine' }, snapshot[1], snapshot[2]], 'p1');
    expect(await stored(inner)).toEqual(['p1:mine', 'p2:remote']);
    await repo.flush();
    expect(transport.server.get('profile:p3')!.body).toBeNull();
    expect((transport.server.get('profile:p2')!.body as Profile).name).toBe('remote');
  });

  it('rejected-push adoption: the server version a push lost to survives the next stale save', async () => {
    const { repo, inner, transport, env } = setup();
    await repo.saveProfiles([profile('p1'), profile('p2')], 'p1');
    await repo.flush();
    const snapshot = (await repo.loadProfiles()).profiles;
    env.now = 2000;
    await repo.saveProfiles([snapshot[0], { ...snapshot[1], name: 'old-local' }], 'p1'); // pending push of p2
    transport.put({ key: 'profile:p2', body: profile('p2', 'server'), updatedAt: 9000 }); // newer on the server
    await repo.flush(); // rejected: the server version is adopted
    expect(await stored(inner)).toEqual(['p1:p1', 'p2:server']);
    await repo.saveProfiles([{ ...snapshot[0], name: 'mine' }, { ...snapshot[1], name: 'old-local' }], 'p1');
    expect((await stored(inner))[1]).toBe('p2:server');
  });

  it('a local deletion from the list still deletes, a local edit still wins over the stored one', async () => {
    const { repo, inner } = setup();
    await repo.saveProfiles([profile('p1'), profile('p2')], 'p1');
    const snapshot = (await repo.loadProfiles()).profiles;
    await repo.saveProfiles([snapshot[0]], 'p1');
    expect(await stored(inner)).toEqual(['p1:p1']);
    await repo.saveProfiles([{ ...snapshot[0], name: 'x' }], 'p1');
    expect(await stored(inner)).toEqual(['p1:x']);
  });
});

describe('network ownership (several tabs, one syncing instance)', () => {
  it('a paused instance marks saves but never talks to the transport', async () => {
    const { repo, transport, env, meta } = setup();
    repo.pause();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    await repo.start();
    expect(transport.pushes).toHaveLength(0);
    expect(transport.pulls).toHaveLength(0);
    expect(env.timers).toHaveLength(0);
    expect(JSON.parse(meta.m.get('bv.sync')!).keys).toEqual(['streak:2']);
  });

  it('on resume it takes over the marks and stamps another instance wrote, and seeds nothing twice', async () => {
    const { repo, make, transport, env } = setup();
    const secondary = make();
    secondary.pause();
    repo.pause();
    await repo.start().catch(() => {});
    await repo.resume();
    await repo.start();
    env.now = 3000;
    await secondary.saveStreak(3, { cur: 7, best: 7 }); // saved by the passive tab
    await repo.refresh(); // the owner learns of it (storage event)
    expect(transport.server.get('streak:3')).toEqual({ key: 'streak:3', body: { cur: 7, best: 7 }, updatedAt: 3000 });
  });

  it('a refresh with nothing new pushes nothing', async () => {
    const { repo, transport } = setup();
    await repo.start();
    const before = transport.pushes.length;
    await repo.refresh();
    expect(transport.pushes.length).toBe(before);
  });

  it('a tab that becomes owner later does not reseed documents the previous owner seeded', async () => {
    const { repo, inner, make, transport, env } = setup();
    await inner.saveStreak(2, { cur: 1, best: 1 }); // pre-sync data: only a seed stamps it
    const later = make(); // opened before the first owner seeded
    later.pause();
    await repo.start();
    const stamp = transport.server.get('streak:2')!.updatedAt;
    env.now = 8000;
    await later.resume();
    await later.start();
    expect(transport.pushes.flat().filter(d => d.key === 'streak:2')).toHaveLength(1);
    expect(transport.server.get('streak:2')!.updatedAt).toBe(stamp);
  });
});

describe('device identity change (reset)', () => {
  it('reset clears marks, stamps, seed marker and cursor, so everything local seeds again', async () => {
    const { repo, meta, transport, env } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.start();
    transport.server.clear(); // a new, empty device
    env.now = 6000;
    await repo.reset();
    expect(meta.m.has('bv.sync')).toBe(false);
    await repo.start();
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 6000 });
  });
});

describe('401 means: no retry in this session', () => {
  it('a 401 arms no backoff timer and reports failing once', async () => {
    const { repo, transport, env } = setup();
    transport.failWith = new TransportError('HTTP 401', 401);
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await env.fire(); // the batch timer of the save; its push gets the 401
    expect(transport.pushes).toHaveLength(1);
    expect(env.timers).toHaveLength(0); // no backoff retry
  });
});

describe('suspend: the cloud is off for the rest of the page', () => {
  it('resume does not re-activate, nothing is pushed and no server document is adopted', async () => {
    const { repo, inner, transport, env } = setup();
    await repo.saveProfiles([profile('p1')], 'p1');
    repo.suspend();
    expect(repo.suspended).toBe(true);
    await repo.resume();
    transport.put({ key: 'profile:p2', body: profile('p2'), updatedAt: 5000 });
    env.now = 9000;
    await repo.start();
    await repo.flush();
    expect(transport.server.has('profile:p1')).toBe(false);
    expect(await stored(inner)).toEqual(['p1:p1']);
  });
});
