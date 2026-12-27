import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { SyncingRepository, TransportError, type SyncStatus } from '../../../src/storage/syncing-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { newProfileStats } from '../../../src/profile/model';
import { preferredInputs } from '../../../src/profile/input-selection';
import type { Profile } from '../../../src/config/types';
import type { SyncDoc } from '../../../packages/shared/src/protocol';
import { FakeEnv, MemoryTransport, netError } from './memory-transport';
import { repositoryContract } from './repository-contract';

const gid = () => 'id1';
const profile = (id: string, name = id): Profile => ({
  id, name, color: 'Orange', device: 'auto', ball: 'ball:white', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'cap', 'ball:white'],
});
const mapKv = (m = new Map<string, string>()): KeyValueStore & { m: Map<string, string> } =>
  ({ m, get: k => m.get(k) ?? null, set: (k, v) => { m.set(k, v); }, remove: k => { m.delete(k); } });

type MapKv = ReturnType<typeof mapKv>;
/** A store whose `set`/`remove`/`get` can be broken per key, sharing one map. */
function brittleKv(m = new Map<string, string>()) {
  const kv = mapKv(m);
  const fail = { get: (_k: string) => false, set: (_k: string) => false, remove: (_k: string) => false };
  const { get, set, remove } = kv;
  kv.get = k => { if (fail.get(k)) throw new Error('io'); return get(k); };
  kv.set = (k, v) => { if (fail.set(k)) throw new Error('quota'); set(k, v); };
  kv.remove = k => { if (fail.remove(k)) throw new Error('denied'); remove(k); };
  return { kv, fail };
}

/** `meta` is the raw store under `inner`, as in production (one localStorage). */
function setup(opts: { meta?: MapKv; inner?: MemoryRepository; transport?: MemoryTransport } = {}) {
  const meta = opts.meta ?? mapKv();
  const inner = opts.inner ?? new MemoryRepository(gid, meta);
  const transport = opts.transport ?? new MemoryTransport();
  const env = new FakeEnv();
  const statuses: SyncStatus[] = [];
  const repo = new SyncingRepository(inner, meta, transport, env, s => statuses.push(s));
  const restart = () => new SyncingRepository(inner, meta, transport, env, s => statuses.push(s));
  const dirty = () => ((JSON.parse(meta.m.get('bv.sync') ?? '{}').keys ?? []) as string[]).sort();
  return { repo, inner, meta, transport, env, statuses, restart, dirty };
}

repositoryContract('SyncingRepository', s => {
  const kv: KeyValueStore = { get: k => s.getItem(k), set: (k, v) => s.setItem(k, v), remove: k => s.removeItem(k) };
  return new SyncingRepository(new MemoryRepository(gid, kv), kv, new MemoryTransport(), new FakeEnv());
});

describe('SyncingRepository outbox', () => {
  it('marks a saved streak dirty in bv.sync with the injected clock and pushes its current content', async () => {
    const { repo, meta, transport, env } = setup();
    await repo.saveStreak(2, { cur: 1, best: 3 });
    expect(JSON.parse(meta.m.get('bv.sync')!).keys).toEqual(['streak:2']); // key-only mark
    await repo.flush();
    expect(transport.pushes).toEqual([[{ key: 'streak:2', body: { cur: 1, best: 3 }, updatedAt: env.now }]]);
  });

  it('a profile change that goes back to the loaded value is stored and pushed (#2985)', async () => {
    const { repo, inner, transport } = setup();
    await repo.saveProfiles([profile('a')], 'a'); await repo.loadProfiles();
    await repo.saveProfiles([{ ...profile('a'), color: 'Blau' }], 'a'); await repo.flush();
    await repo.saveProfiles([profile('a')], 'a'); await repo.flush();
    expect((await inner.loadProfiles()).profiles[0].color).toBe('Orange');
    expect(transport.pushes.at(-1)).toMatchObject([{ key: 'profile:a', body: { color: 'Orange' } }]);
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

  it('failed document write: the mark stays, the push sends the document that is really there', async () => {
    const { kv, fail } = brittleKv();
    const { repo, transport, env } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    const t0 = transport.pushes[0][0].updatedAt;
    env.now = 5000; fail.set = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    await repo.flush();
    expect(transport.pushes[1]).toEqual([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: t0 }]);
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 1, best: 1 });
  });

  it('crash between mark and document write: the next push sends the still-current local body, cloud unchanged', async () => {
    class Crashy extends MemoryRepository {
      crash = false;
      override async saveStreak(l: number, s: { cur: number; best: number }) { if (this.crash) throw new Error('killed'); return super.saveStreak(l, s); }
    }
    const meta = mapKv();
    const inner = new Crashy(gid, meta);
    const { repo, restart, transport, env, dirty } = setup({ meta, inner });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    const before = transport.server.get('streak:2')!;
    inner.crash = true; env.now = 7000;
    await expect(repo.saveStreak(2, { cur: 9, best: 9 })).rejects.toThrow('killed');
    expect(dirty()).toEqual(['streak:2']); // the mark is durable
    inner.crash = false;
    await restart().flush();
    expect(transport.server.get('streak:2')).toEqual(before);
    expect(dirty()).toEqual([]);
  });

  it('#600 a first save whose document write failed sends nothing: no tombstone at 0, and mark and stamp are gone', async () => {
    const { kv, fail } = brittleKv();
    const { repo, transport, dirty, restart } = setup({ meta: kv });
    const stamps = () => Object.keys(JSON.parse(kv.m.get('bv.sync') ?? '{}').stamps ?? {});
    fail.set = k => k === 'bv.streak.0';
    expect(await repo.saveStreak(0, { cur: 4, best: 4 })).toEqual({ ok: false, reason: 'local' });
    await repo.start();
    await repo.flush();
    expect(transport.pushes.flat().filter(d => d.key === 'streak:0')).toEqual([]);
    expect(transport.server.has('streak:0')).toBe(false);
    expect(dirty()).toEqual([]);
    expect(stamps()).toEqual([]);
    await restart().start(); // a reload leaves no pending stamp behind either
    expect(stamps()).toEqual([]);
    expect(dirty()).toEqual([]);
    fail.set = () => false;
    await repo.saveStreak(0, { cur: 5, best: 5 }); // the key still syncs normally afterwards
    await repo.flush();
    expect(transport.server.get('streak:0')).toMatchObject({ body: { cur: 5, best: 5 } });
    expect(transport.server.get('streak:0')!.updatedAt).toBeGreaterThan(0);
  });

  it('deleteStats marks, removes the document and pushes a tombstone', async () => {
    const { repo, inner, transport, env, dirty } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    env.now = 4000;
    await repo.deleteStats('p');
    expect(dirty()).toEqual(['stats:p']);
    expect(await inner.loadStats('p')).toEqual(newProfileStats());
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'stats:p', body: null, updatedAt: 4000 }]);
  });

  it('a failed removal leaves the document and the push sends its body, not a tombstone', async () => {
    const { kv, fail } = brittleKv();
    const { repo, transport } = setup({ meta: kv });
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    fail.remove = () => true;
    expect(await repo.deleteStats('p')).toEqual({ ok: false, reason: 'local' });
    await repo.flush();
    const last = transport.pushes.at(-1)![0];
    expect(last.key).toBe('stats:p');
    expect((last.body as { games: number }).games).toBe(3);
    expect(last.updatedAt).toBe(1000); // the previous confirmed stamp, not the delete time
    expect(transport.server.get('stats:p')!.body).not.toBeNull();
  });

  it('a stale mark on an unchanged document pushes the same body and updatedAt', async () => {
    const { repo, meta, transport, env, restart } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    const first = transport.pushes[0][0];
    meta.m.set('bv.sync', JSON.stringify({ ...JSON.parse(meta.m.get('bv.sync')!), keys: ['streak:2'] }));
    env.now = 90000;
    await restart().flush();
    expect(transport.pushes[1]).toEqual([first]);
  });

  it('settings and tour players stay local', async () => {
    const { repo, meta } = setup();
    await repo.saveSettings((await repo.loadSettings()) ?? (await import('../../../src/storage/settings-codec')).defaultSettings(), []);
    expect(meta.m.has('bv.sync')).toBe(false);
  });

  it('write-ahead: when bv.sync cannot be written the document is not written and the save reports local', async () => {
    const { kv: meta, fail } = brittleKv(); let broken = true;
    fail.set = k => broken && k === 'bv.sync';
    const { repo, inner, statuses, dirty } = setup({ meta });
    expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual({ ok: false, reason: 'local' });
    expect(await inner.loadStreak(2)).toEqual({ cur: 0, best: 0 });
    expect(await repo.saveProfiles([profile('a')], 'a')).toEqual({ ok: false, reason: 'local' });
    expect((await inner.loadProfiles()).profiles).toEqual([]);
    expect(statuses).toEqual([{ kind: 'failing' }]);
    broken = false;
    expect(await repo.saveStreak(2, { cur: 2, best: 2 })).toEqual({ ok: true });
    expect(await inner.loadStreak(2)).toEqual({ cur: 2, best: 2 });
    expect(dirty()).toEqual(['profile:a', 'streak:2']);
    expect(statuses).toEqual([{ kind: 'failing' }, { kind: 'ok' }]);
  });

  it('a read that throws is not treated as corrupt JSON: no write, other fields survive, failing is reported', async () => {
    const { kv: meta, fail } = brittleKv(); meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['streak:1'] }));
    meta.m.set('bv.streak.1', JSON.stringify({ cur: 1, best: 1 }));
    let broken = true;
    fail.get = k => broken && k === 'bv.sync';
    const { repo, inner, statuses, transport } = setup({ meta });
    expect(statuses).toEqual([{ kind: 'failing' }]);
    expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual({ ok: false, reason: 'local' });
    expect(await inner.loadStreak(2)).toEqual({ cur: 0, best: 0 });
    expect(JSON.parse(meta.m.get('bv.sync')!)).toEqual({ seeded: true, keys: ['streak:1'] });
    broken = false;
    expect(await repo.saveStreak(2, { cur: 1, best: 1 })).toEqual({ ok: true });
    expect(JSON.parse(meta.m.get('bv.sync')!).keys.sort()).toEqual(['streak:1', 'streak:2']); // persisted entry reloaded, not erased
    expect(JSON.parse(meta.m.get('bv.sync')!).seeded).toBe(true);
    expect(statuses).toEqual([{ kind: 'failing' }, { kind: 'ok' }]);
    await repo.flush();
    expect(transport.server.has('streak:1')).toBe(true);
  });

  it('corrupt JSON resets only the outbox field', async () => {
    const meta = mapKv(); meta.m.set('bv.sync', '{nope');
    const { repo, dirty } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    expect(dirty()).toEqual(['streak:2']);
  });

  it('keeps other fields of bv.sync when it writes the outbox', async () => {
    const meta = mapKv(); meta.m.set('bv.sync', JSON.stringify({ seeded: true, cursor: 7 }));
    const { repo, transport } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    expect(JSON.parse(meta.m.get('bv.sync')!)).toMatchObject({ seeded: true, cursor: 7, keys: ['streak:2'] });
    await repo.flush();
    expect(transport.server.has('streak:2')).toBe(true);
    expect(JSON.parse(meta.m.get('bv.sync')!)).toMatchObject({ seeded: true, cursor: 7 });
    expect(JSON.parse(meta.m.get('bv.sync')!).keys).toBeUndefined();
  });

  it('ignores a corrupt bv.sync', async () => {
    const meta = mapKv(); meta.m.set('bv.sync', '{nope');
    const { repo, transport } = setup({ meta });
    await repo.flush();
    expect(transport.pushes).toEqual([]);
  });
});

describe('SyncingRepository profiles and stats', () => {
  it('syncs identities across real device preference maps without importing old remote inputs', async () => {
    const desktopCaps = { hasFine: true, hasCoarse: false, hasTilt: false };
    const mobileCaps = { hasFine: false, hasCoarse: true, hasTilt: true };
    const desktop = setup();
    desktop.meta.m.set('bv.identities', JSON.stringify([{ ...profile('a'), device: 'wasd' }]));
    expect(await desktop.repo.initializeInputs(desktopCaps)).toEqual({ ok: true });
    expect(await desktop.repo.setInputSelection('a', ['gamepad'])).toEqual({ ok: true });
    await desktop.repo.start();

    const mobile = setup({ transport: desktop.transport });
    expect(await mobile.repo.initializeInputs(mobileCaps)).toEqual({ ok: true });
    desktop.transport.put({ key: 'profile:a', body: { ...profile('a', 'Old cloud'), device: 'arrows' }, updatedAt: 5000 });
    await mobile.repo.start();
    const mobileSettings = (await mobile.repo.loadSettings())!;
    expect(mobileSettings.inputPreferences.choices).not.toHaveProperty('profile:a');
    expect(mobileSettings.inputPreferences.recovery).not.toHaveProperty('profile:a');
    expect(preferredInputs(mobileSettings.inputPreferences, 'a', mobileCaps)).toEqual(['touch']);
    expect(JSON.parse(mobile.meta.m.get('bv.identities')!)[0]).not.toHaveProperty('device');

    expect(await mobile.repo.setInputSelection('a', ['tilt'])).toEqual({ ok: true });
    const loaded = await mobile.repo.loadProfiles();
    mobile.env.now = 9000;
    expect(await mobile.repo.saveProfiles(loaded.profiles.map(p => ({ ...p, name: 'Mobile rename' })), 'a')).toEqual({ ok: true });
    await mobile.repo.flush();
    await desktop.restart().start();
    expect((await desktop.repo.loadProfiles()).profiles[0].name).toBe('Mobile rename');
    expect((await desktop.repo.loadSettings())!.inputPreferences.choices['profile:a']).toEqual(['gamepad']);
    expect((await mobile.repo.loadSettings())!.inputPreferences.choices['profile:a']).toEqual(['tilt']);

    const freshMobile = setup({ transport: desktop.transport });
    expect(await freshMobile.repo.initializeInputs(mobileCaps)).toEqual({ ok: true });
    await freshMobile.repo.start();
    expect((await freshMobile.repo.loadProfiles()).profiles[0].name).toBe('Mobile rename');
    expect(preferredInputs((await freshMobile.repo.loadSettings())!.inputPreferences, 'a', mobileCaps)).toEqual(['touch']);
    expect((await freshMobile.repo.loadSettings())!.inputPreferences.choices).not.toHaveProperty('profile:a');
    for (const doc of desktop.transport.pushes.flat()) {
      if (doc.body !== null) {
        expect(doc.body).not.toHaveProperty('device');
        expect(doc.body).not.toHaveProperty('inputPreferences');
      }
    }
    expect(desktop.transport.server.get('profile:a')!.body).toMatchObject({ id: 'a', name: 'Mobile rename' });
    expect(desktop.transport.server.get('profile:a')!.body).not.toHaveProperty('device');
  });

  it('invalidates local choices and migration recovery after remote deletion before restoring the same identity', async () => {
    const caps = { hasFine: true, hasCoarse: false, hasTilt: false };
    const device = setup();
    device.meta.m.set('bv.identities', JSON.stringify([{ ...profile('a'), device: 'wasd' }]));
    await device.repo.initializeInputs(caps);
    await device.repo.start();
    const original = (await device.repo.loadSettings())!.inputPreferences;
    expect(original.choices['profile:a']).toEqual(['wasd']);
    expect(original.recovery['profile:a']).toEqual(['wasd']);

    device.transport.put({ key: 'profile:a', body: null, updatedAt: 9000 });
    await device.restart().start();
    expect((await device.repo.loadProfiles()).profiles).toEqual([]);
    const deleted = (await device.repo.loadSettings())!.inputPreferences;
    expect(deleted.choices).not.toHaveProperty('profile:a');
    expect(deleted.recovery).not.toHaveProperty('profile:a');
    expect(deleted.deleted).toContain('profile:a');

    device.transport.put({ key: 'profile:a', body: { ...profile('a', 'Restored'), device: 'arrows' }, updatedAt: 12000 });
    const restored = device.restart();
    await restored.initializeInputs(caps);
    await restored.start();
    expect((await restored.loadProfiles()).profiles[0].name).toBe('Restored');
    const prefs = (await restored.loadSettings())!.inputPreferences;
    expect(prefs.choices).not.toHaveProperty('profile:a');
    expect(prefs.recovery).not.toHaveProperty('profile:a');
    expect(preferredInputs(prefs, 'a', caps)).toEqual(['wasd']);
    expect(JSON.parse(device.meta.m.get('bv.identities')!)[0]).not.toHaveProperty('device');
  });

  it('does not publish an input-only profile edit or assign it a new cloud version after restart', async () => {
    const { repo, meta, transport, env, restart, dirty } = setup();
    await repo.saveProfiles([{ ...profile('a'), device: 'wasd' }], 'a');
    await repo.flush();
    const original = transport.pushes[0][0];
    env.now = 8000;
    await repo.saveProfiles([{ ...profile('a'), device: 'mouse' }], 'a');
    expect(dirty()).toEqual([]);

    meta.m.set('bv.identities', JSON.stringify([{ ...profile('a'), device: 'tilt' }]));
    meta.m.set('bv.sync', JSON.stringify({ ...JSON.parse(meta.m.get('bv.sync')!), keys: ['profile:a'] }));
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([original]);
    expect(transport.pushes.at(-1)![0].body).not.toHaveProperty('device');
    expect(dirty()).toEqual([]);
  });

  it('filters old outbox profiles and remote input fields while keeping each device settings local', async () => {
    const first = setup();
    first.meta.m.set('bv.identities', JSON.stringify([{ ...profile('a'), device: 'wasd' }]));
    first.meta.m.set('bv.settings', '{"inputPreferences":{"a":["wasd"]}}');
    first.meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['profile:a'] }));
    await first.restart().flush();
    const uploaded = first.transport.pushes[0][0];
    expect(uploaded.body).not.toHaveProperty('device');
    expect(uploaded.body).toMatchObject({ id: 'a', name: 'a' });

    const second = setup();
    second.meta.m.set('bv.settings', '{"inputPreferences":{"a":["touch"]}}');
    second.transport.put({ key: 'profile:a', body: { ...profile('a', 'Remote'), device: 'tilt' }, updatedAt: 9000 });
    await second.repo.start();
    const restored = JSON.parse(second.meta.m.get('bv.identities')!)[0];
    expect(restored).toMatchObject({ id: 'a', name: 'Remote' });
    expect(restored).not.toHaveProperty('device');
    expect(first.meta.m.get('bv.settings')).toBe('{"inputPreferences":{"a":["wasd"]}}');
    expect(second.meta.m.get('bv.settings')).toBe('{"inputPreferences":{"a":["touch"]}}');
  });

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
    const meta = mapKv(); const inner = new MemoryRepository(gid, meta);
    await inner.saveProfiles([profile('a')], 'a');
    const { repo } = setup({ meta, inner });
    const { profiles, activeId } = await repo.loadProfiles();
    await repo.saveProfiles(profiles, activeId);
    expect(meta.m.has('bv.sync')).toBe(false);
  });

  it('first save diffs against what the inner store already holds', async () => {
    const meta = mapKv(); const inner = new MemoryRepository(gid, meta);
    await inner.saveProfiles([profile('a'), profile('b')], 'a');
    const { repo, dirty } = setup({ meta, inner });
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

  it('on a seeded device a body never versioned here gets the seed version (a clock reading), never 0', async () => {
    const { inner, meta, transport, env, restart } = setup();
    await inner.saveStreak(2, { cur: 1, best: 1 }); // written, but never stamped
    meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['streak:2'] }));
    env.now = 5000;
    await restart().flush();
    expect(transport.pushes).toEqual([[{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 5000 }]]);
  });

  it('the mark and the pending stamp are written in one bv.sync write before the document', async () => {
    const { kv: meta } = brittleKv();
    const writes: string[] = [];
    const set = meta.set; meta.set = (k, v) => { writes.push(k === 'bv.sync' ? `sync:${JSON.stringify(JSON.parse(v).stamps)}` : k); set(k, v); };
    const { repo } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    expect(JSON.parse(writes[0].slice(5))).toEqual({ 'streak:2': { t: 1000, pending: true, h: expect.any(String), presync: true } });
    expect(writes[1]).toBe('bv.streak.2');
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2']).toEqual({ t: 1000, h: expect.any(String) });
  });

  it('crash between document write and stamp confirmation: the stored body proves the write, the push uses its t', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env, restart, dirty } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed at 1000
    env.now = 9000;
    let syncWrites = 0;
    fail.set = k => k === 'bv.sync' && ++syncWrites > 1; // the mark goes through, the confirmation throws
    await repo.saveStreak(2, { cur: 6, best: 6 });
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 9000, pending: true, prev: 1000 });
    fail.set = () => false;
    env.now = 20000;
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
    expect(dirty()).toEqual([]);
  });

  it('crash after confirmed 1000 with server at 5000: the proven local write at 9000 wins, the server version is not adopted', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 }); // another device
    env.now = 9000;
    let syncWrites = 0;
    fail.set = k => k === 'bv.sync' && ++syncWrites > 1;
    await repo.saveStreak(2, { cur: 6, best: 6 }); // crash before confirmation
    fail.set = () => false;
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('a transient read failure in the confirmation leaves the stamp pending, the push still proves it and sends its t', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, inner, transport, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 });
    env.now = 9000;
    fail.get = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 6, best: 6 })).toEqual({ ok: true });
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 9000, pending: true });
    fail.get = () => false;
    await repo.flush();
    expect(transport.server.get('streak:2')!.updatedAt).toBe(9000);
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('a proven pending stamp survives being replaced by a save whose document write fails', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, inner, transport, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 });
    env.now = 9000;
    fail.get = k => k === 'bv.streak.2'; // the confirmation read fails, the write succeeded
    expect(await repo.saveStreak(2, { cur: 6, best: 6 })).toEqual({ ok: true });
    fail.get = () => false;
    env.now = 9500;
    fail.set = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 7, best: 7 })).toEqual({ ok: false, reason: 'local' });
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 9500, pending: true, prev: 9000 });
    fail.set = () => false;
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
    expect(transport.server.get('streak:2')!.updatedAt).toBe(9000);
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('an unreadable settlement keeps the replaced proof: the stored 9000 body goes out at 9000 after a failed 10000 write', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env, restart } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 });
    env.now = 9000;
    fail.get = k => k === 'bv.streak.2'; // confirmation read fails, write succeeds
    expect(await repo.saveStreak(2, { cur: 6, best: 6 })).toEqual({ ok: true });
    env.now = 10000;
    fail.set = k => k === 'bv.streak.2'; // settlement read still fails, and so does the write
    expect(await repo.saveStreak(2, { cur: 7, best: 7 })).toEqual({ ok: false, reason: 'local' });
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 10000, pending: true, prev: 1000, proofs: [{ t: 9000 }] });
    fail.get = () => false; fail.set = () => false;
    await restart().flush(); // the proofs survive a reload
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
    expect(transport.server.get('streak:2')!.updatedAt).toBe(9000);
  });

  it('an unreadable settlement followed by a successful write: the body matches the newest proof and goes out at 10000', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush();
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 });
    env.now = 9000;
    fail.get = k => k === 'bv.streak.2';
    await repo.saveStreak(2, { cur: 6, best: 6 });
    env.now = 10000;
    expect(await repo.saveStreak(2, { cur: 7, best: 7 })).toEqual({ ok: true }); // settlement and confirmation reads fail
    fail.get = () => false;
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 7, best: 7 }, updatedAt: 10000 }]);
  });

  it('a chain of two unreadable settlements resolves on the next successful read', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    env.now = 9000;
    fail.get = k => k === 'bv.streak.2';
    await repo.saveStreak(2, { cur: 6, best: 6 }); // stored, unconfirmed
    fail.set = k => k === 'bv.streak.2';
    env.now = 10000; await repo.saveStreak(2, { cur: 7, best: 7 });
    env.now = 11000; await repo.saveStreak(2, { cur: 8, best: 8 });
    const stamp = () => JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2'];
    expect(stamp()).toMatchObject({ t: 11000, prev: 1000, proofs: [{ t: 10000 }, { t: 9000 }] });
    fail.get = () => false; // readable again; the next write still fails
    env.now = 12000; await repo.saveStreak(2, { cur: 9, best: 9 });
    expect(stamp()).toEqual({ t: 12000, pending: true, h: expect.any(String), prev: 9000 });
    fail.set = () => false;
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
  });

  it('past the proof cap a save is refused untouched instead of evicting the proof that matches the stored body', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, inner, transport, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 5000 });
    fail.get = k => k === 'bv.streak.2'; // document reads fail from here on, outbox writes succeed
    env.now = 9000;
    expect(await repo.saveStreak(2, { cur: 6, best: 6 })).toEqual({ ok: true }); // stored, unconfirmed
    fail.set = k => k === 'bv.streak.2';
    for (let i = 1; i <= 8; i++) {
      env.now = 9000 + i * 100;
      expect(await repo.saveStreak(2, { cur: 10 + i, best: 10 + i })).toEqual({ ok: false, reason: 'local' });
    }
    const stamp = () => JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2'];
    expect(stamp().proofs).toHaveLength(8);
    expect(stamp().proofs.at(-1)).toMatchObject({ t: 9000 });
    const before = meta.m.get('bv.sync');
    env.now = 10000;
    expect(await repo.saveStreak(2, { cur: 99, best: 99 })).toEqual({ ok: false, reason: 'local' }); // refused: would evict
    expect(meta.m.get('bv.sync')).toBe(before);
    fail.get = () => false; fail.set = () => false;
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]);
    expect(transport.server.get('streak:2')!.updatedAt).toBe(9000);
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('past the proof cap a deletion proof is kept: the tombstone goes out at its delete time', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env } = setup({ meta });
    await repo.saveStats('p', { ...newProfileStats(), games: 1 });
    await repo.flush(); // confirmed 1000
    transport.server.set('stats:p', { key: 'stats:p', body: { ...newProfileStats(), games: 5 }, updatedAt: 5000 });
    fail.get = k => k === 'bv.stats.p';
    env.now = 9000;
    expect(await repo.deleteStats('p')).toEqual({ ok: true }); // removed, unconfirmed
    fail.set = k => k === 'bv.stats.p';
    for (let i = 1; i <= 8; i++) {
      env.now = 9000 + i * 100;
      expect(await repo.saveStats('p', { ...newProfileStats(), games: 10 + i })).toEqual({ ok: false, reason: 'local' });
    }
    const before = meta.m.get('bv.sync');
    expect(await repo.saveStats('p', { ...newProfileStats(), games: 99 })).toEqual({ ok: false, reason: 'local' });
    expect(meta.m.get('bv.sync')).toBe(before);
    fail.get = () => false; fail.set = () => false;
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'stats:p', body: null, updatedAt: 9000 }]);
    expect(transport.server.get('stats:p')!.body).toBeNull();
    expect(meta.m.has('bv.stats.p')).toBe(false);
  });

  it('a failing outbox write leaves the stamp and the proof chain untouched', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env, restart } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    fail.get = k => k === 'bv.streak.2';
    env.now = 9000; await repo.saveStreak(2, { cur: 6, best: 6 }); // stored, unconfirmed
    const stamp = () => JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2'];
    const before = stamp();
    fail.set = k => k === 'bv.sync';
    for (let i = 1; i <= 12; i++) {
      env.now = 9000 + i * 100;
      expect(await repo.saveStreak(2, { cur: 10 + i, best: 10 + i })).toEqual({ ok: false, reason: 'local' });
    }
    fail.set = () => false;
    env.now = 20000; await repo.saveStreak(1, { cur: 1, best: 1 }); // a later outbox write persists memory
    expect(stamp()).toEqual(before);
    expect(before.proofs).toBeUndefined();
    fail.get = () => false;
    await restart().flush();
    expect(transport.pushes.at(-1)).toContainEqual({ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 });
  });

  it('re-saving a body already in the proof chain adds no duplicate proof', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, env } = setup({ meta });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    fail.get = k => k === 'bv.streak.2';
    env.now = 9000; await repo.saveStreak(2, { cur: 6, best: 6 }); // A, stored
    fail.set = k => k === 'bv.streak.2';
    const proofs = () => (JSON.parse(meta.m.get('bv.sync')!).stamps['streak:2'].proofs ?? []).map((p: { t: number }) => p.t);
    env.now = 9100; await repo.saveStreak(2, { cur: 7, best: 7 }); // B
    expect(proofs()).toEqual([9000]);
    env.now = 9200; await repo.saveStreak(2, { cur: 7, best: 7 }); // B again
    expect(proofs()).toEqual([9000]);
    env.now = 9300; await repo.saveStreak(2, { cur: 6, best: 6 }); // A again: the new stamp shadows the old A proof
    expect(proofs()).toEqual([9200]);
  });

  it('a pending profile write still proves after another profile save rewrites the list with normalised entries', async () => {
    const { kv: meta, fail } = brittleKv();
    const { repo, transport, env } = setup({ meta });
    await repo.loadProfiles();
    transport.server.set('profile:a', { key: 'profile:a', body: profile('a', 'cloud'), updatedAt: 5000 });
    env.now = 9000;
    const { inventory, skin, country, ball, ballEquipmentVersion, device, color, name, id } = profile('a', 'local');
    const reordered = { inventory, skin, country, ball, ballEquipmentVersion, device, color, name, id, extra: 'dropped on load' } as Profile; // not the codec's shape
    let reads = 0;
    fail.get = k => k === 'bv.identities' && ++reads === 2; // the save's own snapshot reads fine; the proof read of the stored body fails
    expect(await repo.saveProfiles([reordered], 'a')).toEqual({ ok: true });
    fail.get = () => false;
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['profile:a']).toMatchObject({ t: 9000, pending: true });
    const loaded = await repo.loadProfiles(); // normalises and resets the baseline
    env.now = 9500;
    await repo.saveProfiles([...loaded.profiles, profile('b')], 'a'); // whole list rewritten
    expect(Object.keys(JSON.parse(meta.m.get('bv.identities')!)[0])[0]).toBe('id');
    await repo.flush();
    const pushedA = transport.pushes.at(-1)!.find(d => d.key === 'profile:a')!;
    expect(pushedA.updatedAt).toBe(9000);
    expect((transport.server.get('profile:a')!.body as Profile).name).toBe('local');
  });

  it('a pending stats stamp proves regardless of property order in the stored body', async () => {
    const { meta, inner, transport, env, restart } = setup();
    const repo = restart();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    const stored = JSON.parse(meta.m.get('bv.stats.p')!) as Record<string, unknown>;
    const reversed = Object.fromEntries(Object.entries(stored).reverse());
    meta.m.set('bv.stats.p', JSON.stringify(reversed));
    const sync = JSON.parse(meta.m.get('bv.sync')!);
    sync.stamps['stats:p'] = { ...sync.stamps['stats:p'], pending: true, prev: 0 }; // as if the confirmation was lost
    meta.m.set('bv.sync', JSON.stringify(sync));
    env.now = 20000;
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'stats:p', body: reversed, updatedAt: 1000 }]);
    expect((await inner.loadStats('p')).games).toBe(3);
  });

  it('crash between mark and document write: the old body does not prove the pending stamp and keeps its time', async () => {
    const { meta, transport, env, restart } = setup();
    meta.m.set('bv.streak.2', JSON.stringify({ cur: 1, best: 1 }));
    meta.m.set('bv.sync', JSON.stringify({ keys: ['streak:2'], stamps: { 'streak:2': { t: 9000, pending: true, h: 'not-the-old-body', prev: 1000 } } }));
    env.now = 20000;
    await restart().flush();
    expect(transport.pushes).toEqual([[{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1000 }]]);
  });

  it('a lost write over pre-sync data (presync, no prev): the stored body gets a clock version, not 0', async () => {
    const { meta, transport, env, restart } = setup();
    meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['streak:2'], stamps: { 'streak:2': { t: 4000, pending: true, h: 'lost-write', presync: true } } }));
    meta.m.set('bv.streak.2', JSON.stringify({ cur: 6, best: 6 }));
    env.now = 9000;
    await restart().flush();
    expect(transport.pushes).toEqual([[{ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 9000 }]]);
  });

  it('a stale confirmed stamp on an unchanged document re-pushes the same t', async () => {
    const { repo, meta, transport, env, restart } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    const first = transport.pushes[0][0];
    meta.m.set('bv.sync', JSON.stringify({ ...JSON.parse(meta.m.get('bv.sync')!), keys: ['stats:p'] }));
    env.now = 90000;
    await restart().flush();
    expect(transport.pushes[1]).toEqual([first]);
    expect(first.updatedAt).toBe(1000);
  });

  it('absent raw stats push a tombstone with the delete-time stamp, also after a crash before confirmation', async () => {
    const { repo, meta, transport, env, restart } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    env.now = 4000;
    await repo.deleteStats('p');
    // simulate the crash: the confirmation never reached bv.sync
    meta.m.set('bv.sync', JSON.stringify({ keys: ['stats:p'], stamps: { 'stats:p': { t: 4000, pending: true, h: 'del', prev: 1000 } } }));
    env.now = 8000;
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'stats:p', body: null, updatedAt: 4000 }]);
  });

  it('saving default stats pushes the body, not a tombstone, even when the stamp is lost', async () => {
    const { repo, meta, transport, env, restart } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    env.now = 2000;
    await repo.saveStats('p', newProfileStats());
    meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['stats:p'] }));
    await restart().flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'stats:p', body: newProfileStats(), updatedAt: 2000 }]);
    expect(transport.server.get('stats:p')!.body).not.toBeNull();
  });

  it('corrupt raw stats are skipped: no defaults, no tombstone, the mark stays and the push backs off', async () => {
    const { repo, meta, transport, env, dirty } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.saveStreak(1, { cur: 1, best: 1 });
    meta.m.set('bv.stats.p', '{corrupt');
    await env.fire();
    expect(transport.pushes).toEqual([[expect.objectContaining({ key: 'streak:1' })]]);
    expect(transport.server.has('stats:p')).toBe(false);
    expect(dirty()).toEqual(['stats:p']);
    expect(env.timers.map(t => t.ms)).toEqual([1000]);
  });

  it('a raw read that throws keeps the mark, pushes nothing for the key and never tombstones it', async () => {
    const { kv, fail } = brittleKv();
    const { repo, transport, env, dirty } = setup({ meta: kv });
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    const pushed = transport.pushes.length;
    await repo.saveStats('p', { ...newProfileStats(), games: 4 });
    fail.get = k => k === 'bv.stats.p';
    await repo.flush();
    expect(transport.pushes).toHaveLength(pushed);
    expect(dirty()).toEqual(['stats:p']);
    expect((transport.server.get('stats:p')!.body as { games: number }).games).toBe(3);
    expect(env.timers).not.toHaveLength(0); // a retry is pending
    fail.get = () => false;
    await env.fire();
    expect((transport.server.get('stats:p')!.body as { games: number }).games).toBe(4);
    expect(dirty()).toEqual([]);
  });

  it('an unreadable profile list does not tombstone marked profiles', async () => {
    const { kv, fail } = brittleKv();
    const { repo, transport, dirty } = setup({ meta: kv });
    await repo.saveProfiles([profile('a')], 'a');
    await repo.flush();
    await repo.saveProfiles([profile('a', 'renamed')], 'a');
    fail.get = k => k === 'bv.identities';
    await repo.flush();
    expect(transport.server.get('profile:a')!.body).toEqual({
      id: 'a', name: 'a', color: 'Orange', ball: 'ball:white', ballEquipmentVersion: 2, country: 'DE',
      skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'plain', 'cap', 'ball:white'],
    });
    expect(dirty()).toEqual(['profile:a']);
  });

  it('re-projects a pending version 1 profile on load through the guarded path, keeping other dirty keys and the cursor', async () => {
    const v1 = { id: 'a', name: 'a', color: 'Gold', ball: 'ball:white', ballEquipmentVersion: 1, country: 'DE', device: 'auto', skin: { id: 'plain', parts: ['cap'] }, inventory: ['bumps', 'ball:logo', 'plain', 'cap', 'ball:white'] };
    const meta = mapKv(new Map<string, string>([
      ['bv.identities', JSON.stringify([v1])],
      ['bv.sync', JSON.stringify({ seeded: true, cursor: 19, keys: ['profile:a', 'streak:2'], stamps: { 'profile:a': { t: 7, h: 'pre-upgrade', pending: true, prev: 6 } } })],
    ]));
    const { repo } = setup({ meta });
    const { profiles } = await repo.loadProfiles();
    expect(profiles[0]).toMatchObject({ ballEquipmentVersion: 2, color: 'Gold' });
    expect(profiles[0].inventory).toEqual(expect.arrayContaining(['color:Rot', 'color:Blau', 'color:Grün', 'color:Gelb', 'color:Orange', 'color:Gold']));
    expect(JSON.parse(meta.m.get('bv.identities')!)[0]).toMatchObject({ ballEquipmentVersion: 2 });
    const outbox = JSON.parse(meta.m.get('bv.sync')!);
    expect(outbox.cursor).toBe(19);
    expect(outbox.seeded).toBe(true);
    expect(outbox.keys).toEqual(expect.arrayContaining(['profile:a', 'streak:2']));
    expect(outbox.stamps['profile:a'].t).toBeGreaterThan(7);
    expect(outbox.stamps['profile:a'].h).not.toBe('pre-upgrade');
  });

  it('unparseable bv.identities skips profile keys without a tombstone', async () => {
    const { repo, meta, transport, env, dirty } = setup();
    await repo.saveProfiles([profile('a')], 'a');
    meta.m.set('bv.identities', '[{broken');
    await env.fire();
    expect(transport.pushes).toEqual([]);
    expect(dirty()).toEqual(['profile:a']);
    expect(env.timers.map(t => t.ms)).toEqual([1000]);
  });

  it('missing bv.identities with legacy bv.profiles present (uncommitted migration) skips profile keys', async () => {
    const { meta, transport, env, restart, dirty } = setup();
    meta.m.set('bv.profiles', JSON.stringify([{ id: 'a', name: 'a' }]));
    meta.m.set('bv.sync', JSON.stringify({ keys: ['profile:a'], stamps: { 'profile:a': { t: 500, h: 'x' } } }));
    const repo = restart();
    await repo.flush();
    expect(transport.pushes).toEqual([]);
    expect(dirty()).toEqual(['profile:a']);
    expect(env.timers.map(t => t.ms)).toEqual([1000]);
  });

  it('a profile absent from a parsed bv.identities list is a tombstone with its delete-time stamp', async () => {
    const { repo, transport, env } = setup();
    await repo.saveProfiles([profile('a'), profile('b')], 'a');
    await repo.flush();
    env.now = 6000;
    await repo.saveProfiles([profile('a')], 'a');
    await repo.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'profile:b', body: null, updatedAt: 6000 }]);
  });

  it('pushes the raw stored body without re-encoding it', async () => {
    const { meta, transport, restart } = setup();
    meta.m.set('bv.stats.p', JSON.stringify({ games: 2, extra: 'kept' }));
    meta.m.set('bv.sync', JSON.stringify({ seeded: true, keys: ['stats:p'] }));
    await restart().flush();
    expect(transport.pushes[0][0].body).toEqual({ games: 2, extra: 'kept' });
  });

  it('an all-invalid batch keeps the mark, sends nothing, counts a failure and arms no timer', async () => {
    const { repo, meta, transport, env, dirty } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    meta.m.set('bv.streak.2', JSON.stringify({ cur: -1, best: 1 })); // stored but invalid
    await env.fire();
    expect(transport.pushes).toEqual([]);
    expect(dirty()).toEqual(['streak:2']);
    expect(repo.blockedKeys()).toEqual(['streak:2']);
    expect(env.timers).toEqual([]);
    for (let i = 0; i < 4; i++) await repo.flush();
    expect(repo.blockedKeys()).toEqual(['streak:2']);
    await repo.saveStreak(2, { cur: 2, best: 2 }); // fixed by the next save
    await env.fire();
    expect(repo.blockedKeys()).toEqual([]);
    expect(dirty()).toEqual([]);
  });

  it('an all-invalid batch reports failing after repeated attempts', async () => {
    const { repo, meta, statuses } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    meta.m.set('bv.streak.2', JSON.stringify({ cur: 'x', best: 1 }));
    for (let i = 0; i < 5; i++) await repo.flush();
    expect(statuses).toEqual([{ kind: 'failing' }]);
  });

  it('a mixed batch pushes the valid keys, reports success for them and keeps the invalid key marked', async () => {
    const { repo, meta, transport, env, dirty, statuses } = setup();
    await repo.saveStreak(1, { cur: 1, best: 1 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    meta.m.set('bv.streak.2', JSON.stringify({ cur: -1, best: 1 }));
    await env.fire();
    expect(transport.pushes).toEqual([[expect.objectContaining({ key: 'streak:1' })]]);
    expect(dirty()).toEqual(['streak:2']);
    expect(repo.blockedKeys()).toEqual(['streak:2']);
    expect(env.timers).toEqual([]);
    expect(statuses).toEqual([]);
  });

  it('a key the server reports invalid stays local and blocked without backoff while the others are acknowledged', async () => {
    const { repo, transport, env, dirty, statuses } = setup();
    transport.invalidKeys.add('streak:2');
    await repo.saveStreak(1, { cur: 1, best: 1 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await env.fire();
    expect(transport.server.has('streak:1')).toBe(true);
    expect(dirty()).toEqual(['streak:2']);
    expect(repo.blockedKeys()).toEqual(['streak:2']);
    expect(env.timers).toEqual([]);
    for (let i = 0; i < 4; i++) await repo.flush();
    expect(statuses).toEqual([]);
    expect(env.timers).toEqual([]);
  });

  it('keeps the stamp of a tombstone as its deletion version once the server acknowledged it', async () => {
    const { repo, meta, env } = setup();
    await repo.saveStats('p', { ...newProfileStats(), games: 3 });
    await repo.flush();
    env.now = 4000;
    await repo.deleteStats('p');
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['stats:p']).toEqual({ t: 4000, h: 'del' });
    await repo.flush();
    expect(JSON.parse(meta.m.get('bv.sync')!)).toEqual({ stamps: { 'stats:p': { t: 4000, h: 'del' } } });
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
    for (let i = 0; i < 4; i++) await env.fire(); // failures 1..4
    expect(statuses).toEqual([]);
    await env.fire(); // failure 5
    expect(statuses).toEqual([{ kind: 'failing' }]);
    for (let i = 0; i < 3; i++) await env.fire();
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

describe('SyncingRepository oversized pushes (413)', () => {
  it('halves the batch until the server accepts it', async () => {
    const { repo, transport, dirty, statuses } = setup();
    transport.maxDocs = 1;
    for (const l of [1, 2, 3]) await repo.saveStreak(l, { cur: l, best: l });
    await repo.flush();
    expect([...transport.server.keys()].sort()).toEqual(['streak:1', 'streak:2', 'streak:3']);
    expect(dirty()).toEqual([]);
    expect(statuses).toEqual([]);
  });

  it('a single oversized document reports failing, stays dirty and backs off', async () => {
    const { repo, transport, dirty, statuses, env } = setup();
    transport.maxDocs = 0;
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await env.fire();
    expect(statuses).toEqual([{ kind: 'failing' }]);
    expect(dirty()).toEqual(['streak:2']);
    expect(await env.fire()).toBe(1000);
    expect(await env.fire()).toBe(2000);
  });

  it('keeps the part of a split batch that went through when the other part is too large', async () => {
    const { repo, transport, dirty } = setup();
    const real = transport.push.bind(transport);
    transport.push = async docs => {
      if (docs.some(d => d.key === 'streak:3')) { transport.pushes.push(docs); throw new TransportError('big', 413); }
      return real(docs);
    };
    for (const l of [1, 2, 3]) await repo.saveStreak(l, { cur: l, best: l });
    await repo.flush();
    expect([...transport.server.keys()].sort()).toEqual(['streak:1', 'streak:2']);
    expect(dirty()).toEqual(['streak:3']);
  });
});

describe('SyncingRepository races and failed adoption', () => {
  it('overlapping saveProfiles calls do not leave a stale tombstone for a restored profile', async () => {
    const { repo, transport, dirty } = setup();
    await repo.saveProfiles([profile('a'), profile('b')], 'a');
    await repo.flush();
    await Promise.all([repo.saveProfiles([profile('a')], 'a'), repo.saveProfiles([profile('a'), profile('b')], 'a')]);
    expect(dirty()).toEqual(['profile:b']);
    await repo.flush();
    expect(transport.server.get('profile:b')!.body).not.toBeNull();
  });

  it('a local save during adoption of a server document is not overwritten', async () => {
    class HookRepo extends MemoryRepository {
      hook: (() => void) | null = null;
      override async saveProfiles(p: Profile[], a: string | null) { const h = this.hook; this.hook = null; h?.(); return super.saveProfiles(p, a); } // fires inside the adoption's list write
    }
    const meta = mapKv();
    const inner = new HookRepo(gid, meta);
    const { repo, transport, env } = setup({ meta, inner });
    transport.server.set('profile:b', { key: 'profile:b', body: profile('b', 'remote'), updatedAt: 3000 });
    await repo.saveProfiles([profile('a'), profile('b', 'old')], 'a');
    let local: Promise<unknown> = Promise.resolve();
    transport.duringPush = async () => {
      transport.duringPush = null;
      inner.hook = () => { env.now = 9999; local = repo.saveProfiles([profile('a'), profile('b', 'local')], 'a'); };
    };
    await repo.flush();
    await local;
    await repo.flush();
    expect((await inner.loadProfiles()).profiles.map(p => `${p.id}:${p.name}`)).toEqual(['a:a', 'b:local']);
    expect((transport.server.get('profile:b')!.body as Profile).name).toBe('local');
  });

  it('a failed adoption write keeps the key dirty, counts as a failure and never reports recovery', async () => {
    const { kv, fail } = brittleKv(); let broken = false;
    fail.set = k => broken && k === 'bv.streak.2';
    const { repo, inner, transport, statuses, dirty, env } = setup({ meta: kv });
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 7, best: 8 }, updatedAt: 99999 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    broken = true;
    await env.fire();
    expect(dirty()).toEqual(['streak:2']);
    expect(statuses).toEqual([]);
    expect(env.timers.map(t => t.ms)).toEqual([1000]);
    broken = false;
    await env.fire();
    expect(dirty()).toEqual([]);
    expect(await inner.loadStreak(2)).toEqual({ cur: 7, best: 8 });
    expect(statuses).toEqual([]);
  });

  it('a failed adoption write does not clear an earlier failing status', async () => {
    const { kv, fail } = brittleKv(); let broken = false;
    fail.set = k => broken && k === 'bv.streak.2';
    const { repo, transport, statuses, env } = setup({ meta: kv });
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 7, best: 8 }, updatedAt: 99999 });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    transport.failWith = new TransportError('x', 413);
    await env.fire();
    expect(statuses).toEqual([{ kind: 'failing' }]);
    transport.failWith = null; broken = true;
    await env.fire();
    expect(statuses).toEqual([{ kind: 'failing' }]);
  });
});

describe('SyncingRepository start: seed, pull, merge', () => {
  const stats = (games: number) => ({ ...newProfileStats(), games });
  /** Local data written before the sync layer existed: straight into the inner repository. */
  async function preload(inner: MemoryRepository) {
    await inner.saveProfiles([profile('p1')], 'p1');
    await inner.saveStats('p1', stats(3));
    await inner.saveStreak(2, { cur: 1, best: 2 });
  }
  const pushedKeys = (t: MemoryTransport) => t.pushes.flat().map(d => d.key).sort();

  it('seeds existing local profiles, stats and streaks once, and pushes them', async () => {
    const { repo, inner, transport, restart, meta } = setup();
    await preload(inner);
    await repo.start();
    expect([...transport.server.keys()].sort()).toEqual(['profile:p1', 'stats:p1', 'streak:2']);
    expect(JSON.parse(meta.m.get('bv.sync')!).seeded).toBe(true);
    await restart().start();
    expect(pushedKeys(transport)).toEqual(['profile:p1', 'stats:p1', 'streak:2']); // second boot seeds nothing again
  });

  it('seeds all documents with one updatedAt from the injected clock', async () => {
    const { repo, inner, transport, env } = setup();
    await preload(inner);
    env.now = 4242;
    await repo.start();
    expect([...transport.server.values()].map(d => d.updatedAt)).toEqual([4242, 4242, 4242]);
  });

  it('commits a pending legacy migration before seeding, so migrated profiles are uploaded', async () => {
    const { repo, meta, transport } = setup();
    meta.m.set('bv.profiles', JSON.stringify([{ ...profile('legacy'), stats: stats(7) }]));
    await repo.start();
    expect([...transport.server.keys()].sort().filter(k => k.startsWith('profile:') || k.startsWith('stats:')).length).toBe(2);
  });

  it('a crash between the dirty write and the marker re-seeds without duplicates or a newer stamp', async () => {
    const { kv, fail } = (() => { const m = mapKv(); return { kv: m, fail: { on: false } }; })();
    const set = kv.set;
    kv.set = (k, v) => { if (fail.on && k === 'bv.sync' && v.includes('"seeded"')) throw new Error('quota'); set(k, v); };
    const { repo, inner, transport, env, restart } = setup({ meta: kv, inner: new MemoryRepository(gid, kv) });
    await preload(inner);
    fail.on = true;
    await repo.start();
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBeUndefined();
    fail.on = false;
    env.now = 9999;
    await restart().start();
    expect(pushedKeys(transport)).toEqual(['profile:p1', 'stats:p1', 'streak:2']);
    expect([...transport.server.values()].every(d => d.updatedAt === 1000)).toBe(true);
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBe(true);
  });

  it('adopts a newer remote document and does not push the local one', async () => {
    const { repo, transport, env } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 }); // updatedAt 1000
    await repo.flush();
    transport.pushes.length = 0;
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 });
    env.now = 6000;
    await repo.start();
    expect(await repo.loadStreak(2)).toEqual({ cur: 5, best: 5 });
    expect(transport.pushes).toEqual([]);
  });

  it('keeps a newer local document and pushes it over the older remote one', async () => {
    const { repo, transport, env } = setup();
    env.now = 8000;
    await repo.saveStreak(2, { cur: 9, best: 9 });
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 });
    await repo.start();
    expect(await repo.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 9, best: 9 }, updatedAt: 8000 });
  });

  it('a remote tombstone removes local stats', async () => {
    const { repo, inner, transport } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', stats(4)); // updatedAt 1000
    await repo.flush();
    transport.put({ key: 'stats:p1', body: null, updatedAt: 3000 });
    await repo.start();
    expect((await repo.loadStats('p1')).games).toBe(0);
  });

  it('a remote profile tombstone removes the profile and does not come back through a push', async () => {
    const { repo, inner, transport } = setup();
    await repo.saveProfiles([profile('p1'), profile('p2')], 'p1');
    await repo.flush();
    transport.put({ key: 'profile:p2', body: null, updatedAt: 3000 });
    await repo.start();
    expect((await inner.loadProfiles()).profiles.map(p => p.id)).toEqual(['p1']);
    expect(transport.server.get('profile:p2')?.body).toBeNull();
  });

  it('adds a remote-only profile and stats', async () => {
    const { repo, inner, transport } = setup();
    transport.put({ key: 'profile:r1', body: profile('r1'), updatedAt: 3000 });
    transport.put({ key: 'stats:r1', body: stats(11), updatedAt: 3000 });
    await repo.start();
    expect((await inner.loadProfiles()).profiles.map(p => p.id)).toEqual(['r1']);
    expect((await repo.loadStats('r1')).games).toBe(11);
  });

  it('converges on equal updatedAt: the larger body string wins on both sides', async () => {
    const a = setup(), b = setup();
    await a.repo.saveStreak(2, { cur: 1, best: 1 }); // t 1000
    await b.repo.saveStreak(2, { cur: 2, best: 2 }); // t 1000
    await a.repo.flush();
    b.transport.put({ ...a.transport.server.get('streak:2')! }); // via the transport, so the pull sees it
    await b.repo.start();
    expect(await b.repo.loadStreak(2)).toEqual({ cur: 2, best: 2 });
    expect(b.transport.server.get('streak:2')!.body).toEqual({ cur: 2, best: 2 });
    // the other direction: the remote holds the larger body
    const c = setup();
    await c.repo.saveStreak(2, { cur: 1, best: 1 });
    c.transport.put({ key: 'streak:2', body: { cur: 2, best: 2 }, updatedAt: 1000 });
    await c.repo.start();
    expect(await c.repo.loadStreak(2)).toEqual({ cur: 2, best: 2 });
  });

  it('a live body beats a tombstone with the same stamp', async () => {
    const { repo, transport } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 }); // t 1000
    transport.put({ key: 'streak:2', body: null, updatedAt: 1000 });
    await repo.start();
    expect(await repo.loadStreak(2)).toEqual({ cur: 1, best: 1 });
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 1, best: 1 });
  });

  it('stores the cursor next to the outbox, keeps it across writes, and resumes from it', async () => {
    const { repo, meta, transport, restart } = setup();
    transport.put({ key: 'streak:3', body: { cur: 1, best: 1 }, updatedAt: 10 });
    await repo.start();
    expect(JSON.parse(meta.m.get('bv.sync')!).cursor).toBe(1);
    await repo.saveStreak(2, { cur: 1, best: 1 }); // outbox write must keep seeded and cursor
    const kept = JSON.parse(meta.m.get('bv.sync')!);
    expect(kept.cursor).toBe(1);
    expect(kept.seeded).toBe(true);
    transport.pulls.length = 0;
    await restart().start();
    expect(transport.pulls[0]).toBe(1);
  });

  it('pages through pulls until the cursor stops moving', async () => {
    const { repo, transport } = setup();
    for (let i = 0; i < 5; i++) transport.put({ key: `streak:${i}`, body: { cur: i, best: i }, updatedAt: 10 });
    transport.pageSize = 2;
    await repo.start();
    expect(await repo.loadStreak(4)).toEqual({ cur: 4, best: 4 });
    expect(transport.pulls).toEqual([0, 2, 4, 5]);
  });

  it('skips invalid remote documents and still advances the cursor', async () => {
    const { repo, meta, transport } = setup();
    transport.put({ key: 'streak:2', body: { cur: -1, best: 'x' }, updatedAt: 10 });
    await repo.start();
    expect(await repo.loadStreak(2)).toEqual({ cur: 0, best: 0 });
    expect(JSON.parse(meta.m.get('bv.sync')!).cursor).toBe(1);
  });

  it('never rejects when the pull fails, keeps the cursor, and still pushes', async () => {
    const { repo, meta, transport } = setup();
    await repo.saveStreak(2, { cur: 1, best: 1 });
    transport.pullFailWith = netError();
    await expect(repo.start()).resolves.toBeUndefined();
    expect(JSON.parse(meta.m.get('bv.sync')!).cursor).toBeUndefined();
    expect(transport.server.has('streak:2')).toBe(true);
  });

  it('does not hold local loads or saves back while the pull is in flight', async () => {
    const { repo, transport } = setup();
    let release!: () => void, entered!: () => void;
    const inFlight = new Promise<void>(r => { entered = r; });
    transport.duringPull = () => { entered(); return new Promise<void>(r => { release = r; }); };
    const started = repo.start();
    await inFlight;
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
    await expect(repo.saveStreak(2, { cur: 1, best: 1 })).resolves.toEqual({ ok: true });
    release();
    await started;
    expect(transport.server.has('streak:2')).toBe(true);
  });

  it('a transient read failure during the seed keeps it incomplete: no pull, newer local content survives and uploads later', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await preload(inner); // local stats p1 games 3, never stamped
    transport.put({ key: 'stats:p1', body: stats(1), updatedAt: 500 }); // older remote
    fail.get = k => k === 'bv.stats.p1';
    await repo.start();
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBeUndefined();
    expect(transport.pulls).toEqual([]);
    expect(transport.server.get('stats:p1')!.updatedAt).toBe(500);
    fail.get = () => false;
    env.now = 2000;
    await restart().start();
    expect((await inner.loadStats('p1')).games).toBe(3);
    expect(transport.server.get('stats:p1')).toEqual({ key: 'stats:p1', body: stats(3), updatedAt: 2000 });
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBe(true);
  });

  it('an unreadable profile list keeps the seed incomplete and skips the pull', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport } = setup({ meta: kv });
    await preload(inner);
    transport.put({ key: 'profile:p1', body: profile('p1', 'remote'), updatedAt: 500 });
    fail.get = k => k === 'bv.identities';
    await repo.start();
    expect(transport.pulls).toEqual([]);
    fail.get = () => false;
    expect((await inner.loadProfiles()).profiles[0].name).toBe('p1');
  });

  it('a delayed page captured before a local delete does not resurrect the acknowledged deletion', async () => {
    const { repo, inner, transport, env } = setup();
    await repo.saveProfiles([profile('p1'), profile('p2')], 'p1');
    await repo.flush(); // pushed at 1000
    transport.put({ key: 'profile:p2', body: profile('p2', 'edited elsewhere'), updatedAt: 2000 });
    const realPull = transport.pull.bind(transport);
    let stale: { docs: SyncDoc[]; cursor: number } | null = null;
    transport.pull = async since => {
      stale ??= await realPull(since); // captured now
      env.now = 3000;
      await repo.saveProfiles([profile('p1')], 'p1'); // delete p2 locally
      await repo.flush(); // pushed and acknowledged
      transport.pull = async () => { throw netError(); }; // the next pull fails
      return stale;
    };
    await repo.start();
    expect(stale!.docs.map(d => d.key)).toContain('profile:p2');
    expect((await inner.loadProfiles()).profiles.map(p => p.id)).toEqual(['p1']);
    expect(transport.server.get('profile:p2')!.body).toBeNull();
  });

  it('a remote tombstone over an absent document is kept as the deletion version', async () => {
    const { repo, meta, transport } = setup();
    transport.put({ key: 'stats:gone', body: null, updatedAt: 7000 });
    await repo.start();
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['stats:gone']).toEqual({ t: 7000, h: 'del' });
  });

  it('a failed write-ahead stamp for an adoption adopts nothing and keeps the cursor: the page is replayed', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, restart } = setup({ meta: kv });
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 });
    let writes = 0; // seed done; only the adoption's write-ahead fails, later writes would succeed
    transport.duringPull = async () => { fail.set = k => k === 'bv.sync' && writes++ === 0; };
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 0, best: 0 }); // nothing adopted
    expect(JSON.parse(kv.m.get('bv.sync')!).cursor).toBeUndefined();
    fail.set = () => false;
    transport.duringPull = null;
    transport.pulls.length = 0;
    await restart().start();
    expect(transport.pulls[0]).toBe(0); // replayed
    const sync = JSON.parse(kv.m.get('bv.sync')!);
    expect(sync.cursor).toBe(1);
    expect(sync.stamps['streak:2']).toEqual({ t: 5000, h: expect.any(String) });
  });

  it('adoption write-ahead: a metadata write failing after the body write still leaves A proven at its remote version', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 }); // A
    let writes = 0; // the write-ahead stamp lands, the merge's write after the body fails
    transport.duringPull = async () => { fail.set = k => k === 'bv.sync' && writes++ === 1; };
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 5, best: 5 }); // A adopted
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 5000, pending: true });
    fail.set = () => false;
    transport.duringPull = null;
    transport.put({ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 6000 }); // B from another device
    transport.pushes.length = 0;
    env.now = 7000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 }); // B adopted, A not promoted to 7000
    expect(transport.server.get('streak:2')!.updatedAt).toBe(6000);
    expect(transport.pushes.flat().filter(d => d.key === 'streak:2')).toEqual([]);
  });

  it('adoption write-ahead: a failed body write keeps the old body at its own version', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // confirmed 1000
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 }); // A
    transport.duringPull = async () => { fail.set = k => k === 'bv.streak.2'; }; // stamp lands, body write fails
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 1, best: 1 });
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 5000, pending: true, prev: 1000 });
    fail.set = () => false;
    transport.duringPull = null;
    env.now = 9000;
    await restart().start(); // replay: the old body is priced at 1000, A wins and is adopted now
    expect(await inner.loadStreak(2)).toEqual({ cur: 5, best: 5 });
    expect(transport.pushes.flat().every(d => d.key !== 'streak:2' || d.updatedAt === 1000)).toBe(true);
  });

  it('snapshot variant: a failed local save after adopting A does not promote A over a newer remote B', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 }); // A
    let armed = true; // lose the write that records A as a confirmed version (after the body write)
    const set = kv.set;
    kv.set = (k, v) => { if (armed && k === 'bv.sync' && /"streak:2":\{"t":5000,"h":"[0-9a-f]+"\}/.test(v)) { armed = false; throw new Error('quota'); } set(k, v); };
    await repo.start(); // A adopted, its confirmed version not persisted
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 6000 }); // B, not in a pull
    env.now = 7000;
    const again = restart();
    fail.set = k => k === 'bv.streak.2'; // write-ahead ok, body write fails
    expect(await again.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    fail.set = () => false;
    await again.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 }]); // A at its version
    expect(transport.server.get('streak:2')!.updatedAt).toBe(6000);
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 }); // B adopted on rejection
  });

  it('a save while bv.sync is unread reloads it first, so a failed body write keeps the old body at its version', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    await repo.flush(); // A confirmed at 1000, seeded later is irrelevant here
    kv.m.set('bv.sync', JSON.stringify({ ...JSON.parse(kv.m.get('bv.sync')!), seeded: true }));
    transport.server.set('streak:2', { key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 5000 }); // newer B
    let throws = 1;
    fail.get = k => k === 'bv.sync' && throws-- > 0; // only the constructor's read fails
    env.now = 7000;
    const again = restart();
    fail.set = k => k === 'bv.streak.2'; // write-ahead ok, body write fails
    expect(await again.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 7000, pending: true, prev: 1000 });
    fail.set = () => false;
    await again.flush();
    expect(transport.pushes.at(-1)).toEqual([{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1000 }]);
    expect(transport.server.get('streak:2')!.updatedAt).toBe(5000);
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 }); // B adopted, A not promoted
  });

  it('a save is refused while bv.sync stays unreadable: nothing is written', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    const before = kv.m.get('bv.sync');
    fail.get = k => k === 'bv.sync';
    const again = restart();
    expect(await again.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    expect(kv.m.get('bv.sync')).toBe(before);
    expect(await inner.loadStreak(2)).toEqual({ cur: 1, best: 1 });
  });

  /** Rewrite the persisted stamp of `key` as T4 wrote it: pending, no `prev`, no `presync`. */
  const asT4 = (kv: MapKv, key: string) => {
    const sync = JSON.parse(kv.m.get('bv.sync')!);
    const { t, h } = sync.stamps[key];
    sync.stamps[key] = { t, h, pending: true };
    kv.m.set('bv.sync', JSON.stringify(sync));
  };

  it('pre-T5 metadata: an unproven pending stamp without prev or presync is pre-sync data; the seed keeps A over an older remote', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 }); // A, unstamped
    fail.set = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' }); // C never landed
    fail.set = () => false;
    asT4(kv, 'streak:2');
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toEqual({ t: 1000, h: expect.any(String), pending: true });
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 }); // older B
    env.now = 3000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 4, best: 4 }, updatedAt: 3000 }); // seed stamp
  });

  it('pre-T5 metadata: a proven pending stamp keeps its own version', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 });
    fail.get = k => k === 'bv.streak.2'; // C lands, its confirmation read fails
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: true });
    fail.get = () => false;
    asT4(kv, 'streak:2');
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    env.now = 3000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 9, best: 9 }, updatedAt: 1000 }); // its own t
  });

  it('a seed whose bv.sync write fails exposes nothing: an armed flush does not publish the pre-sync body', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 }); // A, pre-sync
    await repo.saveStreak(1, { cur: 1, best: 1 }); // unrelated save: arms a flush
    fail.set = k => k === 'bv.sync'; // metadata writes fail during start() and the flush
    await repo.start();
    await env.fire();
    expect(transport.pushes.flat().map(d => d.key)).not.toContain('streak:2');
    expect(transport.server.has('streak:2')).toBe(false);
    fail.set = () => false;
    transport.put({ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 2000 }); // B from another device
    env.now = 1500; // the restart's seed time is older than B
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 }); // B adopted
    expect(transport.server.get('streak:2')!.updatedAt).toBe(2000);
  });

  it('a failed backstop record changes nothing in memory and keeps the cursor', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env } = setup({ meta: kv });
    await repo.start(); // seeded
    await inner.saveStreak(2, { cur: 4, best: 4 }); // pre-sync body on a seeded device
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    transport.duringPull = async () => { fail.set = k => k === 'bv.sync'; };
    const again = new SyncingRepository(inner, kv, transport, env);
    await again.start();
    await again.flush();
    expect(transport.pushes.flat().map(d => d.key)).not.toContain('streak:2');
    expect(JSON.parse(kv.m.get('bv.sync')!).cursor ?? 0).toBe(0);
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
  });

  it('a profile adoption rewrites the list from the read under the lock: a second read failing cannot drop B', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env } = setup({ meta: kv });
    await repo.saveProfiles([profile('a'), profile('b')], 'a');
    await repo.start(); // seeded, pushed at 1000
    transport.put({ key: 'profile:a', body: profile('a', 'remote'), updatedAt: 5000 }); // page updates only A
    let reads = 0;
    // The page holds B (unchanged) then A. Read 1 is the merge of B, read 2 the merge of A (the read the adoption uses).
    // Every later list read fails: the adoption must not depend on one (a reload would see an empty list and drop B).
    transport.duringPull = async () => { fail.get = k => k === 'bv.identities' && ++reads >= 3; };
    env.now = 6000;
    const again = new SyncingRepository(inner, kv, transport, env);
    await again.start();
    fail.get = () => false;
    const names = (await inner.loadProfiles()).profiles.map(p => `${p.id}:${p.name}`);
    expect(names).toContain('b:b'); // B never dropped
    expect(names).toContain('a:remote');
    expect(transport.server.get('profile:b')!.body).not.toBeNull();
  });

  it('the push-time clock version of a pre-sync body is persisted before publication; a failed record skips the key', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, dirty } = setup({ meta: kv });
    await repo.start(); // seeded
    await inner.saveStreak(2, { cur: 4, best: 4 }); // pre-sync body on a seeded device
    fail.set = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' }); // marked, presync
    fail.set = k => k === 'bv.sync'; // the record of the clock version fails
    env.now = 4000;
    await repo.flush();
    expect(transport.pushes.flat().map(d => d.key)).not.toContain('streak:2');
    expect(dirty()).toContain('streak:2');
    fail.set = () => false;
    env.now = 5000;
    await repo.flush();
    const pushed = transport.pushes.flat().find(d => d.key === 'streak:2')!;
    expect(pushed.body).toEqual({ cur: 4, best: 4 });
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2'].t).toBe(pushed.updatedAt);
  });

  it('stops after a bounded number of pages when the server cursor never settles', async () => {
    const { repo, transport } = setup();
    let n = 0;
    transport.pull = async () => ({ docs: [{ key: 'streak:1', body: { cur: 1, best: 1 }, updatedAt: 10 }], cursor: ++n });
    await repo.start();
    expect(n).toBe(1000);
  });

  it('seeds an existing document whose mark outlived a failed write-ahead: an older remote does not beat it', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 }); // existing, unstamped
    fail.set = k => k === 'bv.sync';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' }); // mark kept, stamp restored
    fail.set = () => false;
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
    const pushed = transport.server.get('streak:2')!;
    expect(pushed.body).toEqual({ cur: 4, best: 4 });
    expect(pushed.updatedAt).toBeGreaterThan(500); // the seed's clock reading, not 0
  });

  it('seeds a marked but unstamped existing profile the same way', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport } = setup({ meta: kv });
    await inner.saveProfiles([profile('p1', 'local')], 'p1');
    fail.set = k => k === 'bv.sync';
    expect(await repo.saveProfiles([profile('p1', 'renamed')], 'p1')).toEqual({ ok: false, reason: 'local' });
    fail.set = () => false;
    transport.put({ key: 'profile:p1', body: profile('p1', 'remote'), updatedAt: 500 });
    await repo.start();
    expect((await inner.loadProfiles()).profiles[0].name).toBe('local');
    expect((transport.server.get('profile:p1')!.body as Profile).name).toBe('local');
  });

  it('a corrupt stats value does not block the seed marker, and the pull runs', async () => {
    const { repo, inner, meta, transport } = setup();
    await preload(inner);
    meta.m.set('bv.stats.p1', '{corrupt');
    transport.put({ key: 'streak:5', body: { cur: 2, best: 2 }, updatedAt: 500 });
    await repo.start();
    const sync = JSON.parse(meta.m.get('bv.sync')!);
    expect(sync.seeded).toBe(true);
    expect(sync.stamps['stats:p1']).toBeUndefined(); // never stamped, never pushed
    expect(transport.pulls[0]).toBe(0);
    expect(await inner.loadStreak(5)).toEqual({ cur: 2, best: 2 });
    expect(transport.server.get('stats:p1')).toBeUndefined();
  });

  it('a readable but corrupt identities list does not block the seed marker', async () => {
    const { repo, meta, transport } = setup();
    meta.m.set('bv.identities', '{"not":"a list"}');
    await repo.start();
    expect(JSON.parse(meta.m.get('bv.sync')!).seeded).toBe(true);
    expect(transport.pulls).toEqual([0]);
  });

  it('a remote version replaces a corrupt local value instead of stalling the cursor', async () => {
    const { repo, inner, meta, transport } = setup();
    meta.m.set('bv.streak.2', '{corrupt');
    transport.put({ key: 'streak:2', body: { cur: 3, best: 3 }, updatedAt: 500 });
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 3, best: 3 });
    expect(JSON.parse(meta.m.get('bv.sync')!).cursor).toBe(1);
  });

  it('a read that throws once during the seed is an error, not corruption: the document is stamped on the next boot', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, restart } = setup({ meta: kv });
    await preload(inner); // stats p1 games 3, unstamped
    transport.put({ key: 'stats:p1', body: stats(1), updatedAt: 500 });
    let throws = 1;
    fail.get = k => k === 'bv.stats.p1' && throws-- > 0; // first read throws, the next one succeeds
    await repo.start();
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBeUndefined();
    expect((await inner.loadStats('p1')).games).toBe(3);
    await restart().start();
    expect((await inner.loadStats('p1')).games).toBe(3);
    const pushed = transport.server.get('stats:p1')!;
    expect((pushed.body as { games: number }).games).toBe(3);
    expect(pushed.updatedAt).toBeGreaterThan(500);
  });

  it('a read that throws once during the merge keeps the cursor; the stamped local document is compared by wins()', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 9, best: 9 }); // stamped 1000
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    let throws = 1;
    transport.duringPull = async () => { fail.get = k => k === 'bv.streak.2' && throws-- > 0; };
    await repo.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(JSON.parse(kv.m.get('bv.sync')!).cursor).toBeUndefined(); // merge stopped, page replays
    transport.duringPull = null;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')).toEqual({ key: 'streak:2', body: { cur: 9, best: 9 }, updatedAt: 1000 });
  });

  it('no push while the seed is incomplete: an unstamped marked document is never sent at 0 or replaced by an older remote', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart, statuses } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 }); // existing, unstamped
    fail.set = k => k === 'bv.sync';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' }); // mark retained
    fail.set = () => false;
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    let throws = 1;
    fail.get = k => k === 'bv.streak.2' && throws-- > 0; // throws during the seed, recovers before any flush
    await repo.start();
    expect(transport.pushes).toEqual([]);
    await repo.saveStreak(3, { cur: 1, best: 1 }); // a save arms a flush on the same instance
    await env.fire();
    expect(transport.pushes.flat().map(d => d.key)).toEqual(['streak:3']); // streak:2 waits for the seed
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
    expect(env.timers).toEqual([]); // no backoff for keys waiting on the seed
    expect(statuses).toEqual([{ kind: 'failing' }, { kind: 'ok' }]); // only the bv.sync write failure and its recovery
    await restart().start();
    const pushed = transport.server.get('streak:2')!;
    expect(pushed.body).toEqual({ cur: 4, best: 4 });
    expect(pushed.updatedAt).toBeGreaterThan(500);
    expect(transport.pushes.flat().every(d => d.updatedAt > 0)).toBe(true);
  });

  it('seed: a body whose pending stamp is unproven (write lost, no prev) is seeded and beats an older remote', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, restart } = setup({ meta: kv });
    await inner.saveStreak(2, { cur: 4, best: 4 }); // no sync metadata
    fail.set = k => k === 'bv.streak.2'; // the write-ahead succeeds, the body write fails
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toMatchObject({ t: 1000, pending: true });
    fail.set = () => false;
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
    const pushed = transport.server.get('streak:2')!;
    expect(pushed.body).toEqual({ cur: 4, best: 4 });
    expect(pushed.updatedAt).toBeGreaterThan(500);
    expect(JSON.parse(kv.m.get('bv.sync')!).stamps['streak:2']).toEqual({ t: pushed.updatedAt, h: expect.any(String) });
  });

  it('merge backstop: the same unproven state on an already seeded device keeps the local body and pushes it with a real stamp', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, restart } = setup({ meta: kv });
    await repo.start(); // seeded, nothing local yet
    await inner.saveStreak(2, { cur: 4, best: 4 }); // written outside this layer, no sync metadata
    fail.set = k => k === 'bv.streak.2';
    expect(await repo.saveStreak(2, { cur: 9, best: 9 })).toEqual({ ok: false, reason: 'local' });
    fail.set = () => false;
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 500 });
    expect(JSON.parse(kv.m.get('bv.sync')!).seeded).toBe(true);
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 4, best: 4 });
    const pushed = transport.server.get('streak:2')!;
    expect(pushed.body).toEqual({ cur: 4, best: 4 });
    expect(pushed.updatedAt).toBeGreaterThan(500);
    expect(transport.pushes.flat().every(d => d.updatedAt > 0)).toBe(true);
  });

  it('the seed does not run while bv.sync could not be read; the next boot seeds and keeps the stamps on disk', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 9, best: 9 }); // stamped 1000 on disk
    await inner.saveStreak(1, { cur: 1, best: 1 }); // unversioned, to be seeded (levels 0..2)
    const onDisk = kv.m.get('bv.sync');
    fail.get = k => k === 'bv.sync';
    env.now = 7000;
    const blind = restart(); // metadata read fails at construction
    await blind.start();
    expect(kv.m.get('bv.sync')).toBe(onDisk); // no new stamps written
    expect(JSON.parse(onDisk!).seeded).toBeUndefined();
    expect(transport.pulls).toEqual([]);
    fail.get = () => false;
    env.now = 8000;
    await restart().start();
    const sync = JSON.parse(kv.m.get('bv.sync')!);
    expect(sync.seeded).toBe(true);
    expect(sync.stamps['streak:2']).toEqual(JSON.parse(onDisk!).stamps['streak:2']); // kept, t 1000
    expect(transport.server.get('streak:2')!.updatedAt).toBe(1000);
    expect(transport.server.get('streak:1')!.updatedAt).toBeGreaterThan(7000);
  });

  it('a bv.sync read that fails only at construction: the seed loads the metadata first and keeps the stamps on disk', async () => {
    const { kv, fail } = brittleKv();
    const { repo, inner, transport, env, restart } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 9, best: 9 }); // stamped 1000 on disk
    await inner.saveStreak(1, { cur: 1, best: 1 }); // unversioned
    let throws = 1;
    fail.get = k => k === 'bv.sync' && throws-- > 0; // only the constructor's read fails
    env.now = 7000;
    await restart().start();
    const sync = JSON.parse(kv.m.get('bv.sync')!);
    expect(sync.stamps['streak:2']).toMatchObject({ t: 1000 }); // not re-stamped at 7000
    expect(transport.server.get('streak:2')!.updatedAt).toBe(1000);
    expect(transport.server.get('streak:1')!.updatedAt).toBe(7000);
  });

  it('a second start() call shares the first', async () => {
    const { repo, transport } = setup();
    await Promise.all([repo.start(), repo.start()]);
    expect(transport.pulls).toEqual([0]);
  });
});

describe('SyncingRepository with two instances over one store', () => {
  const syncOf = (meta: MapKv) => JSON.parse(meta.m.get('bv.sync') ?? '{}') as { keys?: string[]; stamps?: Record<string, unknown>; cursor?: number };

  it("a save in one instance keeps the stamp and mark the other wrote for another key", async () => {
    const { repo: a, meta, restart } = setup();
    const b = restart(); // loaded before A wrote anything
    await a.saveStreak(2, { cur: 1, best: 1 });
    const stampA = syncOf(meta).stamps!['streak:2'];
    expect(stampA).toBeDefined();
    await b.saveStreak(3, { cur: 2, best: 2 });
    expect(syncOf(meta).keys!.sort()).toEqual(['streak:2', 'streak:3']);
    expect(Object.keys(syncOf(meta).stamps!).sort()).toEqual(['streak:2', 'streak:3']);
    expect(syncOf(meta).stamps!['streak:2']).toEqual(stampA);
  });

  it("reviewer's sequence: A adopts streak:2@5000, B saves streak:1, the server gets 6000: a new instance adopts 6000 and pushes nothing for streak:2", async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    const b = restart(); // second tab, loaded before A's adoption
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 5000 });
    await a.start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 5, best: 5 });
    const cursor = syncOf(meta).cursor;
    expect(cursor).toBeGreaterThan(0);
    await b.saveStreak(1, { cur: 1, best: 1 }); // unrelated key
    expect(syncOf(meta).stamps!['streak:2']).toMatchObject({ t: 5000 });
    expect(syncOf(meta).cursor).toBe(cursor);
    transport.put({ key: 'streak:2', body: { cur: 6, best: 6 }, updatedAt: 6000 });
    transport.pushes.length = 0;
    env.now = 7000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
    expect(transport.server.get('streak:2')!.updatedAt).toBe(6000);
    expect(transport.pushes.flat().filter(d => d.key === 'streak:2')).toEqual([]);
  });

  it("A's push ack keeps the mark B re-set mid-push; a third instance uploads B's body", async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    await a.saveStreak(2, { cur: 1, best: 1 }); // A: mark + stamp for streak:2
    const b = restart(); // B loads after A's mark: its save leaves the stored mark alone
    transport.duringPush = async () => {
      env.now = 2000;
      await b.saveStreak(2, { cur: 9, best: 9 }); // B writes a newer stamp while A's request is in flight
    };
    await a.flush();
    transport.duringPush = null;
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 1, best: 1 }); // A's version reached the server
    expect(syncOf(meta).keys).toEqual(['streak:2']); // the ack did not erase B's mark
    transport.pushes.length = 0;
    env.now = 3000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 9, best: 9 });
  });

  it("A saves another key during its held push: the ack still keeps B's mark for streak:2", async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    await a.saveStreak(2, { cur: 1, best: 1 });
    const b = restart();
    let once = true;
    transport.duringPush = async () => {
      if (!once) return;
      once = false;
      env.now = 2000;
      await b.saveStreak(2, { cur: 9, best: 9 });
      await a.saveStreak(3, { cur: 1, best: 1 }); // copies B's stamp for streak:2 into A's baseline
      transport.failWith = netError(); // A's re-push fails: only the stored mark can still carry B's body
    };
    await a.flush();
    transport.duringPush = null;
    transport.failWith = null;
    expect(syncOf(meta).keys).toContain('streak:2');
    env.now = 3000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 9, best: 9 });
  });

  it("B opened while streak:2 was marked; A's ack removes the mark; B's later save re-marks it with B's stamp", async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    await a.saveStreak(2, { cur: 1, best: 1 }); // streak:2 marked in the store
    const b = restart(); // B's baseline lists the mark
    await a.flush(); // A pushes, the ack removes the mark
    expect(syncOf(meta).keys ?? []).toEqual([]);
    env.now = 2000;
    await b.saveStreak(2, { cur: 9, best: 9 }); // B's tab closes before its push
    expect(syncOf(meta).keys).toEqual(['streak:2']);
    expect(syncOf(meta).stamps!['streak:2']).toMatchObject({ t: 2000 });
    transport.pushes.length = 0;
    env.now = 3000;
    await restart().start();
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 9, best: 9 }, updatedAt: 2000 });
  });

  it('the same with B opened while A\'s push is held', async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    await a.saveStreak(2, { cur: 1, best: 1 });
    let b: SyncingRepository | null = null;
    transport.duringPush = async () => { b ??= restart(); };
    await a.flush();
    transport.duringPush = null;
    expect(syncOf(meta).keys ?? []).toEqual([]);
    env.now = 2000;
    await b!.saveStreak(2, { cur: 9, best: 9 });
    expect(syncOf(meta).keys).toEqual(['streak:2']);
    env.now = 3000;
    await restart().start();
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 9, best: 9 }, updatedAt: 2000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
  });

  it('A and B save streak:2 alternately with acks in between: every save leaves a mark until its own ack', async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    const b = restart();
    let n = 0;
    for (const tab of [a, b, a, b, a, b]) {
      env.now = 1000 * ++n;
      await tab.saveStreak(2, { cur: n, best: n });
      expect(syncOf(meta).keys).toEqual(['streak:2']);
      expect(syncOf(meta).stamps!['streak:2']).toMatchObject({ t: env.now });
      if (n < 6) {
        await tab.flush();
        expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: n, best: n }, updatedAt: env.now });
        expect(syncOf(meta).keys ?? []).toEqual([]);
      }
    }
    env.now = 9000;
    await restart().start(); // the last save never pushed: the next boot uploads it
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 6, best: 6 }, updatedAt: 6000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('A and B save streak:2 alternately while the other tab pushes and acks: every save leaves a mark', async () => {
    const { repo: a, inner, meta, transport, env, restart } = setup();
    const b = restart();
    let n = 0;
    for (const [saver, pusher] of [[a, b], [b, a], [a, b], [b, a], [a, b]] as const) {
      env.now = 1000 * ++n;
      await saver.saveStreak(2, { cur: n, best: n });
      expect(syncOf(meta).keys).toEqual(['streak:2']);
      expect(syncOf(meta).stamps!['streak:2']).toMatchObject({ t: env.now });
      await pusher.flush(); // may or may not know the mark; either way the stored mark must survive until an ack covers it
    }
    env.now = 9000;
    await restart().start();
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 5, best: 5 }, updatedAt: 5000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 5, best: 5 });
  });

  it("B pushes A's newer save of streak:2 at A's version, not B's stale one, so it is not rejected and adopted away", async () => {
    const { repo: a, inner, transport, env, restart } = setup();
    const b = restart();
    env.now = 4000;
    await a.saveStreak(2, { cur: 4, best: 4 });
    await b.saveStreak(1, { cur: 1, best: 1 }); // B takes over the mark and A's stamp (4000) for streak:2
    transport.put({ key: 'streak:2', body: { cur: 7, best: 7 }, updatedAt: 5500 }); // another device, not yet pulled
    env.now = 6000;
    await a.saveStreak(2, { cur: 6, best: 6 }); // A: newer than the server; B's memory still holds 4000
    await b.flush(); // B pushes A's body
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 6, best: 6 }, updatedAt: 6000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 6, best: 6 });
  });

  it('a push whose metadata merge fails sends nothing and keeps the mark', async () => {
    const { kv, fail } = brittleKv();
    const { repo, meta, transport } = setup({ meta: kv });
    await repo.saveStreak(2, { cur: 1, best: 1 });
    fail.set = k => k === 'bv.sync';
    await repo.flush();
    expect(transport.pushes).toEqual([]);
    fail.set = () => false;
    expect(syncOf(meta).keys).toEqual(['streak:2']);
    await repo.flush();
    expect(transport.server.get('streak:2')!.body).toEqual({ cur: 1, best: 1 });
  });

  it("B's baseline refreshed by a read after A's ack: B's save still marks streak:2", async () => {
    const { kv, fail } = brittleKv();
    const { repo: a, inner, meta, transport, env, restart } = setup({ meta: kv });
    await a.saveStreak(2, { cur: 1, best: 1 });
    fail.get = k => k === 'bv.sync';
    const b = restart(); // bv.sync unreadable at load: B reloads it before its first save
    fail.get = () => false;
    await a.flush();
    env.now = 2000;
    await b.saveStreak(2, { cur: 9, best: 9 });
    expect(syncOf(meta).keys).toEqual(['streak:2']);
    env.now = 3000;
    await restart().start();
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 9, best: 9 }, updatedAt: 2000 });
    expect(await inner.loadStreak(2)).toEqual({ cur: 9, best: 9 });
  });

  it("a failed bv.sync write in B does not advance its baseline: B's later save still marks streak:2", async () => {
    const { kv, fail } = brittleKv();
    const { repo: a, inner, meta, transport, env, restart } = setup({ meta: kv });
    await a.saveStreak(2, { cur: 1, best: 1 });
    const b = restart();
    await a.flush();
    fail.set = k => k === 'bv.sync';
    expect(await b.saveStreak(3, { cur: 1, best: 1 })).toEqual({ ok: false, reason: 'local' });
    expect(await b.saveStreak(2, { cur: 5, best: 5 })).toEqual({ ok: false, reason: 'local' });
    fail.set = () => false;
    expect(await inner.loadStreak(2)).toEqual({ cur: 1, best: 1 }); // refused saves wrote nothing
    env.now = 2000;
    await b.saveStreak(2, { cur: 9, best: 9 });
    expect(syncOf(meta).keys).toContain('streak:2');
    expect(syncOf(meta).stamps!['streak:2']).toMatchObject({ t: 2000 });
    env.now = 3000;
    await restart().start();
    expect(transport.server.get('streak:2')).toMatchObject({ body: { cur: 9, best: 9 }, updatedAt: 2000 });
  });

  it('the cursor never regresses across instances', async () => {
    const { repo: a, meta, transport, restart } = setup();
    transport.put({ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 5000 });
    transport.put({ key: 'streak:3', body: { cur: 1, best: 1 }, updatedAt: 5000 });
    const b = restart(); // its in-memory cursor is still 0
    await a.start();
    expect(syncOf(meta).cursor).toBe(2);
    transport.pageSize = 1;
    const realPull = transport.pull.bind(transport);
    let calls = 0;
    transport.pull = async since => { if (++calls > 1) throw netError(); return realPull(since); };
    await b.start(); // merges page 1 (cursor 1), then the network drops
    expect(syncOf(meta).cursor).toBe(2);
  });
});

describe('SyncingRepository profile rebase', () => {
  const stored = (meta: MapKv) => (JSON.parse(meta.m.get('bv.identities') ?? '[]') as Profile[]).map(p => `${p.id}:${p.name}`);

  async function twoProfiles(brittle: ReturnType<typeof brittleKv>) {
    const inner = new MemoryRepository(gid, brittle.kv);
    const repo = new SyncingRepository(inner, brittle.kv, new MemoryTransport(), new FakeEnv());
    await inner.saveProfiles([profile('p1'), profile('p2')], 'p1');
    const loaded = await repo.loadProfiles();
    return { repo, inner, loaded };
  }

  it.each([['bv.activeProfile'], ['bv.identities']])('refuses the save untouched when %s cannot be read after the caller loaded its snapshot', async key => {
    const brittle = brittleKv();
    const { repo, loaded } = await twoProfiles(brittle);
    const sync = brittle.kv.m.get('bv.sync') ?? null;
    const before = [JSON.stringify([...brittle.kv.m.entries()].sort())][0];
    brittle.fail.get = k => k === key;
    const edited = loaded.profiles.map(p => (p.id === 'p1' ? { ...p, name: 'renamed' } : p));
    expect(await repo.saveProfiles(edited, 'p1')).toEqual({ ok: false, reason: 'local' });
    brittle.fail.get = () => false;
    expect(JSON.stringify([...brittle.kv.m.entries()].sort())).toBe(before); // documents and metadata unchanged
    expect(brittle.kv.m.get('bv.sync') ?? null).toBe(sync);
    expect(stored(brittle.kv)).toEqual(['p1:p1', 'p2:p2']);
    // once readable again the edit goes through and keeps p2
    expect((await repo.saveProfiles(edited, 'p1')).ok).toBe(true);
    expect(stored(brittle.kv)).toEqual(['p1:renamed', 'p2:p2']);
  });

  it('an unchanged save with an unreadable active id does not wipe the stored list', async () => {
    const brittle = brittleKv();
    const { repo, loaded } = await twoProfiles(brittle);
    brittle.fail.get = k => k === 'bv.activeProfile';
    await repo.saveProfiles(loaded.profiles, 'p1');
    brittle.fail.get = () => false;
    expect(stored(brittle.kv)).toEqual(['p1:p1', 'p2:p2']);
  });
});

describe('SyncingRepository across tabs', () => {
  /** Browser-wide mutual exclusion: one section at a time over the shared store. */
  const mutex = () => { let tail: Promise<unknown> = Promise.resolve(); return <T>(fn: () => Promise<T>): Promise<T> => { const r = tail.then(fn); tail = r.catch(() => {}); return r; }; };
  const tab = (meta: MapKv, exclusive?: <T>(fn: () => Promise<T>) => Promise<T>) => {
    const inner = new MemoryRepository(gid, meta);
    const env = new FakeEnv();
    return { inner, repo: new SyncingRepository(inner, meta, new MemoryTransport(), { clock: env.clock, schedule: env.schedule, exclusive }) };
  };
  const names = (meta: MapKv) => (JSON.parse(meta.m.get('bv.identities') ?? '[]') as Profile[]).map(p => `${p.id}:${p.name}`).sort();

  it('concurrent profile edits in two tabs both survive', async () => {
    const meta = mapKv();
    const lock = mutex();
    const a = tab(meta, lock), b = tab(meta, lock);
    await a.inner.saveProfiles([profile('p1'), profile('p2')], 'p1');
    const [la, lb] = [await a.repo.loadProfiles(), await b.repo.loadProfiles()];
    const edit = (l: typeof la, id: string) => l.profiles.map(p => (p.id === id ? { ...p, name: `${id}-edited` } : p));
    const [ra, rb] = await Promise.all([a.repo.saveProfiles(edit(la, 'p1'), 'p1'), b.repo.saveProfiles(edit(lb, 'p2'), 'p1')]);
    expect([ra.ok, rb.ok]).toEqual([true, true]);
    expect(names(meta)).toEqual(['p1:p1-edited', 'p2:p2-edited']);
  });

  it('a save in one tab and a stamp-bearing save in another keep both documents and marks', async () => {
    const meta = mapKv();
    const lock = mutex();
    const a = tab(meta, lock), b = tab(meta, lock);
    await Promise.all([a.repo.saveStreak(1, { cur: 1, best: 1 }), b.repo.saveStreak(1, { cur: 2, best: 2 }), b.repo.saveStats('p1', newProfileStats())]);
    const sync = JSON.parse(meta.m.get('bv.sync')!) as { keys: string[] };
    expect(sync.keys.sort()).toEqual(['stats:p1', 'streak:1']);
    expect(await a.repo.loadStreak(1)).toEqual({ cur: 2, best: 2 });
  });

  /** Held-response scenarios: tab A pushes and waits for the reply while tab B (stamping at `bAt`) saves the same document. */
  async function heldPush(bAt: number, serverDoc?: SyncDoc) {
    const meta = mapKv();
    const lock = mutex();
    const transport = new MemoryTransport();
    const a = tabWith(meta, lock, transport), b = tabWith(meta, lock, new MemoryTransport());
    b.env.now = bAt;
    if (serverDoc) transport.put(serverDoc);
    await a.repo.saveStreak(1, { cur: 1, best: 1 });
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    let held!: () => void;
    const reached = new Promise<void>(r => { held = r; });
    transport.duringPush = async () => { held(); await gate; };
    const pushing = a.repo.flush();
    await reached; // the request is out, the reply is held
    expect((await b.repo.saveStreak(1, { cur: 2, best: 2 })).ok).toBe(true);
    release();
    await pushing;
    transport.duringPush = null;
    return { meta, a, b, transport };
  }
  const tabWith = (meta: MapKv, exclusive: <T>(fn: () => Promise<T>) => Promise<T>, transport: MemoryTransport) => {
    const inner = new MemoryRepository(gid, meta);
    const env = new FakeEnv();
    return { inner, env, repo: new SyncingRepository(inner, meta, transport, { clock: env.clock, schedule: env.schedule, exclusive }) };
  };

  it('an acknowledgement does not erase the mark and stamp another tab wrote for the same document meanwhile', async () => {
    const { meta, a, transport } = await heldPush(2000);
    expect(JSON.parse(meta.m.get('bv.sync')!).keys).toEqual(['streak:1']); // B's newer save is still to go out
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['streak:1']).toMatchObject({ t: 2000 });
    await a.repo.flush();
    expect(transport.server.get('streak:1')).toMatchObject({ body: { cur: 2, best: 2 }, updatedAt: 2000 });
    expect(JSON.parse(meta.m.get('bv.sync')!).keys ?? []).toEqual([]);
  });

  it('an adoption of a rejected push does not overwrite a newer save of another tab', async () => {
    const { meta, a, transport } = await heldPush(9000, { key: 'streak:1', body: { cur: 7, best: 7 }, updatedAt: 5000 });
    expect(await a.repo.loadStreak(1)).toEqual({ cur: 2, best: 2 }); // B's newer body stands
    expect(JSON.parse(meta.m.get('bv.sync')!).keys).toEqual(['streak:1']);
    await a.repo.flush();
    expect(transport.server.get('streak:1')).toMatchObject({ body: { cur: 2, best: 2 }, updatedAt: 9000 });
  });

  it('every bv.sync mutation (seed, pull cursor, push, acknowledgement, adoption, reset) holds the shared lock', async () => {
    const meta = mapKv();
    const violations: string[] = [];
    let holding = 0;
    let tail: Promise<unknown> = Promise.resolve();
    const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const r = tail.then(async () => { holding++; try { return await fn(); } finally { holding--; } }); tail = r.catch(() => {}); return r; };
    const { get, set, remove } = meta;
    meta.set = (k, v) => { if (k === 'bv.sync' && holding === 0) violations.push(`set ${k}`); set(k, v); };
    meta.remove = k => { if (k === 'bv.sync' && holding === 0) violations.push(`remove ${k}`); remove(k); };
    void get;
    const transport = new MemoryTransport();
    transport.pageSize = 1;
    transport.put({ key: 'streak:0', body: { cur: 3, best: 3 }, updatedAt: 4000 });
    transport.put({ key: 'streak:1', body: { cur: 4, best: 4 }, updatedAt: 4000 });
    transport.put({ key: 'streak:2', body: { cur: 5, best: 5 }, updatedAt: 99999 }); // newer than the local one: its push is rejected
    const t = tabWith(meta, exclusive, transport);
    await t.repo.saveStreak(2, { cur: 1, best: 1 });
    await t.repo.saveProfiles([profile('p1')], 'p1');
    await t.repo.start(); // seed, paged pull with cursor, push, acknowledgement, adoption
    await t.repo.reset();
    expect(JSON.parse(meta.m.get('bv.sync') ?? '{}').cursor).toBeUndefined();
    expect(violations).toEqual([]);
    expect(transport.pulls.length).toBeGreaterThan(1); // the cursor path ran
  });

  it('an adopted rejection drops the mark and confirms the stamp although the next section first re-reads the store', async () => {
    const meta = mapKv();
    const transport = new MemoryTransport();
    transport.put({ key: 'streak:1', body: { cur: 7, best: 7 }, updatedAt: 9000 });
    const t = tabWith(meta, mutex(), transport);
    t.env.now = 5000;
    await t.repo.saveStreak(1, { cur: 1, best: 1 });
    await t.repo.flush(); // rejected, the server version is adopted
    expect(await t.repo.loadStreak(1)).toEqual({ cur: 7, best: 7 });
    const sync = JSON.parse(meta.m.get('bv.sync')!);
    expect(sync.keys ?? []).toEqual([]); // no endless push of the adopted version
    expect(sync.stamps['streak:1']).toMatchObject({ t: 9000 });
    expect(sync.stamps['streak:1'].pending).toBeUndefined();
  });

  it('a delete in the paused tab during the owner\'s pull is not undone by the older server document (#602)', async () => {
    const meta = mapKv();
    const lock = mutex();
    const transport = new MemoryTransport();
    const a = tabWith(meta, lock, transport), b = tabWith(meta, lock, transport);
    b.repo.pause();
    await a.repo.start();
    a.env.now = b.env.now = 3501;
    await a.repo.saveStats('p2', { ...newProfileStats(), games: 28 });
    await a.repo.flush();
    a.repo.pause();
    await b.repo.resume(); // B's memory holds stats:p2 at 3501
    a.env.now = b.env.now = 3502;
    transport.duringPull = async () => { transport.duringPull = null; expect((await a.repo.deleteStats('p2')).ok).toBe(true); };
    await b.repo.start();
    await b.repo.quiesce();
    expect(meta.m.has('bv.stats.p2')).toBe(false);
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['stats:p2']).toEqual({ t: 3502, h: 'del' });
    expect(transport.server.get('stats:p2')).toMatchObject({ body: null, updatedAt: 3502 });
  });

  it('a delete in the same millisecond as the other tab\'s write lands after it, also while that write is being pushed (#603)', async () => {
    const meta = mapKv();
    const lock = mutex();
    const transport = new MemoryTransport();
    const a = tabWith(meta, lock, transport), b = tabWith(meta, lock, transport);
    b.repo.pause();
    await a.repo.start();
    a.env.now = b.env.now = 6893;
    await a.repo.saveStats('p3', { ...newProfileStats(), games: 1 });
    await a.repo.saveStats('p3', { ...newProfileStats(), games: 2 }); // same millisecond: 6894
    a.env.now = b.env.now = 6894;
    transport.duringPush = async () => { transport.duringPush = null; expect((await b.repo.deleteStats('p3')).ok).toBe(true); };
    await a.repo.flush(); // pushes games 2 at 6894 while B deletes
    await a.repo.flush();
    await a.repo.quiesce();
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['stats:p3']).toEqual({ t: 6895, h: 'del' });
    expect(transport.server.get('stats:p3')).toMatchObject({ body: null, updatedAt: 6895 });
    expect(meta.m.has('bv.stats.p3')).toBe(false);
  });

  it('an edit after adopting a document from a clock ahead is not reverted (#603)', async () => {
    const meta = mapKv();
    const transport = new MemoryTransport();
    transport.put({ key: 'streak:1', body: { cur: 7, best: 7 }, updatedAt: 99999 });
    const t = tabWith(meta, mutex(), transport);
    t.env.now = 5000;
    await t.repo.start(); // adopts the future version
    expect(await t.repo.loadStreak(1)).toEqual({ cur: 7, best: 7 });
    expect((await t.repo.saveStreak(1, { cur: 8, best: 8 })).ok).toBe(true);
    await t.repo.flush();
    expect(transport.server.get('streak:1')).toMatchObject({ body: { cur: 8, best: 8 }, updatedAt: 100000 });
    expect(await t.repo.loadStreak(1)).toEqual({ cur: 8, best: 8 });
  });

  it('a merge whose re-read of bv.sync fails adopts nothing; the page replays (#603)', async () => {
    const { kv: meta, fail } = brittleKv();
    const lock = mutex();
    const transport = new MemoryTransport();
    const a = tabWith(meta, lock, transport), b = tabWith(meta, lock, transport);
    b.repo.pause();
    await a.repo.start();
    a.env.now = b.env.now = 3501;
    await a.repo.saveStats('p2', { ...newProfileStats(), games: 28 });
    await a.repo.flush();
    a.repo.pause();
    await b.repo.resume(); // B's memory: stats:p2 at 3501
    a.env.now = b.env.now = 3502;
    let reads = 0;
    transport.duringPull = async () => {
      transport.duringPull = null;
      expect((await a.repo.deleteStats('p2')).ok).toBe(true);
      fail.get = k => k === 'bv.sync' && reads++ === 0; // B's next section cannot re-read what A wrote
    };
    await b.repo.start();
    await b.repo.quiesce();
    expect(reads).toBeGreaterThan(0);
    expect(meta.m.has('bv.stats.p2')).toBe(false); // the older server document was not adopted
    expect(JSON.parse(meta.m.get('bv.sync')!).stamps['stats:p2']).toEqual({ t: 3502, h: 'del' });
    expect(JSON.parse(meta.m.get('bv.sync')!).cursor ?? 0).toBe(0); // the cursor did not pass the refused page
    fail.get = () => false;
    await b.repo.flush();
    expect(transport.server.get('stats:p2')).toMatchObject({ body: null, updatedAt: 3502 });
  });
});

describe('SyncingRepository link-join union', () => {
  const joins = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `h${from + i}`);
  const withJoins = (games: number, linkJoins: string[]) => ({ ...newProfileStats(), games, linkJoins });

  it('297 the union keeps the winner\'s reward streak together with its gold and xp', async () => {
    const { repo, inner, transport, env } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', { ...withJoins(1, ['a']), rewardStreak: 2, gold: 40, goldEarned: 40, xp: 200 });
    await repo.flush();
    transport.put({ key: 'stats:p1', body: { ...withJoins(7, ['b']), rewardStreak: 5, gold: 90, goldEarned: 90, xp: 500 }, updatedAt: env.now + 5000 });
    await repo.start();
    expect(await repo.loadStats('p1')).toMatchObject({ rewardStreak: 5, gold: 90, xp: 500, linkJoins: ['a', 'b'] });
  });

  it('943 the winning stats body takes rewardLevel and gold together; gold is never summed', async () => {
    const { repo, inner, transport, env } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', { ...newProfileStats(), rewardLevel: 3, gold: 100, goldEarned: 100, xp: 400 });
    await repo.flush();
    transport.put({ key: 'stats:p1', body: { ...newProfileStats(), rewardLevel: 5, gold: 250, goldEarned: 250, xp: 1700 }, updatedAt: env.now + 5000 });
    await repo.start();
    const merged = await repo.loadStats('p1');
    expect(merged).toMatchObject({ rewardLevel: 5, gold: 250, xp: 1700 });
  });

  it('a pulled newer stats doc keeps the local-only joins, unions them and pushes the result', async () => {
    const { repo, inner, transport, env } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', withJoins(1, ['a', 'b', 'c']));
    await repo.flush();
    transport.put({ key: 'stats:p1', body: withJoins(7, ['c', 'd']), updatedAt: env.now + 5000 });
    await repo.start();
    const merged = await repo.loadStats('p1');
    expect(merged.games).toBe(7); // other fields: last write wins
    expect(merged.linkJoins).toEqual(['a', 'b', 'c', 'd']);
    const onServer = transport.server.get('stats:p1')!;
    expect((onServer.body as { linkJoins: string[] }).linkJoins).toEqual(['a', 'b', 'c', 'd']); // proof stayed valid: the push was accepted
    expect(onServer.updatedAt).toBeGreaterThan(env.now + 5000);
  });

  it('a local newer doc keeps its fields and gains the remote-only joins', async () => {
    const { repo, inner, transport } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    transport.put({ key: 'stats:p1', body: withJoins(2, ['x', 'y']), updatedAt: 500 });
    await repo.saveStats('p1', withJoins(9, ['y', 'z']));
    await repo.start();
    const merged = await repo.loadStats('p1');
    expect(merged.games).toBe(9);
    expect(merged.linkJoins).toEqual(['x', 'y', 'z']);
    expect((transport.server.get('stats:p1')!.body as { linkJoins: string[] }).linkJoins).toEqual(['x', 'y', 'z']);
    expect(transport.server.get('stats:p1')!.updatedAt).toBeGreaterThan(500); // the union push with its proof was accepted
  });

  it('the same joins in another order are plain last write wins: no union write, no push', async () => {
    const { repo, inner, transport, env, dirty } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', withJoins(1, ['x', 'y']));
    await repo.flush();
    transport.put({ key: 'stats:p1', body: withJoins(7, ['y', 'x']), updatedAt: env.now + 5000 });
    await repo.start();
    const stat = await repo.loadStats('p1');
    expect(stat.games).toBe(7);
    expect(stat.linkJoins).toEqual(['y', 'x']); // the winner's order, not rewritten
    expect(transport.server.get('stats:p1')!.updatedAt).toBe(env.now + 5000);
    expect(dirty()).toEqual([]);
  });

  it('disjoint join sets union, older first', async () => {
    const { repo, inner, transport, env } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', withJoins(1, ['a', 'b']));
    await repo.flush();
    transport.put({ key: 'stats:p1', body: withJoins(2, ['c', 'd']), updatedAt: env.now + 5000 });
    await repo.start();
    expect((await repo.loadStats('p1')).linkJoins).toEqual(['a', 'b', 'c', 'd']);
    expect((transport.server.get('stats:p1')!.body as { linkJoins: string[] }).linkJoins).toEqual(['a', 'b', 'c', 'd']);
  });

  it('caps the union at 16 and drops the oldest', async () => {
    const { repo, inner, transport, env } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', withJoins(1, joins(12)));
    await repo.flush();
    transport.put({ key: 'stats:p1', body: withJoins(2, joins(12, 6)), updatedAt: env.now + 5000 });
    await repo.start();
    expect((await repo.loadStats('p1')).linkJoins).toEqual(joins(18).slice(2));
  });

  it('a second device converges on the union and the invite tier follows the set size', async () => {
    const a = setup();
    await a.inner.saveProfiles([profile('p1')], 'p1');
    await a.repo.saveStats('p1', withJoins(1, joins(3)));
    await a.repo.start();
    const b = setup({ transport: a.transport });
    await b.inner.saveProfiles([profile('p1')], 'p1');
    b.env.now = 2000;
    await b.repo.saveStats('p1', withJoins(1, joins(3, 2)));
    await b.repo.start();
    await b.repo.flush();
    const a2 = a.restart();
    await a2.start();
    for (const repo of [a2, b.repo]) expect((await repo.loadStats('p1')).linkJoins).toEqual(joins(5));
  });

  it('leaves docs without joins on plain last write wins', async () => {
    const { repo, inner, transport } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', { ...newProfileStats(), games: 1 });
    await repo.flush();
    transport.put({ key: 'stats:p1', body: { ...newProfileStats(), games: 5 }, updatedAt: 9000 });
    await repo.start();
    expect(await repo.loadStats('p1')).not.toHaveProperty('linkJoins');
    expect((await repo.loadStats('p1')).games).toBe(5);
  });
});

describe('SyncingRepository claim reconciliation', () => {
  const loser = () => ({ ...newProfileStats(), games: 10, gold: 20, goldEarned: 20, achClaims: { games: 1 } });
  const winner = () => ({ ...newProfileStats(), gold: 3, goldEarned: 100, xp: 7 });
  for (const path of ['pull', 'rejected push', 'local winner'] as const) {
    it(`${path}: persists and pushes the reconciled claim exactly once, including after reload`, async () => {
      const { repo, inner, transport, env, restart } = setup();
      await inner.saveProfiles([profile('p1')], 'p1');
      await repo.saveStats('p1', path === 'local winner' ? winner() : loser());
      transport.put({ key: 'stats:p1', body: path === 'local winner' ? loser() : winner(), updatedAt: path === 'local winner' ? 500 : env.now + 5000 });
      if (path === 'rejected push') await repo.flush(); else await repo.start();
      await repo.flush();
      const expected = { gold: 23, goldEarned: 120, xp: 7, achClaims: { games: 1 } };
      expect(await repo.loadStats('p1')).toMatchObject(expected);
      expect(transport.server.get('stats:p1')?.body).toMatchObject(expected);
      const reloaded = restart();
      await reloaded.start();
      expect(await reloaded.loadStats('p1')).toMatchObject(expected);
    });
  }
  it('a refused merged stats write recovers on reload without losing or doubling the payment', async () => {
    const { repo, inner, transport, env, restart } = setup();
    await inner.saveProfiles([profile('p1')], 'p1');
    await repo.saveStats('p1', loser());
    transport.put({ key: 'stats:p1', body: winner(), updatedAt: env.now + 5000 });
    const save = inner.saveStats.bind(inner);
    inner.saveStats = async () => ({ ok: false, reason: 'local' });
    await repo.start();
    expect(await repo.loadStats('p1')).toMatchObject(loser());
    inner.saveStats = save;
    const reloaded = restart();
    await reloaded.start();
    await reloaded.flush();
    expect(await reloaded.loadStats('p1')).toMatchObject({ gold: 23, goldEarned: 120, achClaims: { games: 1 } });
    expect(transport.server.get('stats:p1')?.body).toMatchObject({ gold: 23, goldEarned: 120 });
  });
});

describe('SyncingRepository write lock', () => {
  type Writer = Parameters<Parameters<SyncingRepository['withWriteLock']>[0]>[0];
  const guardedWrites: [string, (w: Writer) => Promise<unknown>, string][] = [
    ['saveStats', w => w.saveStats('p1', { ...newProfileStats(), wins: 2 }), 'stats:p1'],
    ['deleteStats', w => w.deleteStats('p1'), 'stats:p1'],
    ['saveStreak', w => w.saveStreak(3, { cur: 2, best: 4 }), 'streak:3'],
  ];
  for (const [name, write, key] of guardedWrites) {
    it(`${name} under the write lock marks the outbox exactly like a direct save`, async () => {
      const direct = setup();
      const locked = setup();
      await write(direct.repo);
      await locked.repo.withWriteLock(w => write(w));
      expect(direct.dirty()).toEqual([key]);
      expect(locked.meta.m.get('bv.sync')).toEqual(direct.meta.m.get('bv.sync'));
      await direct.repo.flush();
      await locked.repo.flush();
      expect(locked.transport.pushes).toEqual(direct.transport.pushes);
    });
  }

  it('a settings write under the write lock stays unmarked', async () => {
    const { repo, dirty } = setup();
    const { defaultSettings } = await import('../../../src/storage/settings-codec');
    await repo.withWriteLock(async w => w.saveSettings((await w.loadSettings()) ?? defaultSettings(), []));
    expect(dirty()).toEqual([]);
  });
});
