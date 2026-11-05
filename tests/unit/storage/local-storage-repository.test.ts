import { describe, expect, it } from 'vitest';
import { LocalStorageRepository } from '../../../src/storage/local-storage-repository';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { newProfileStats } from '../../../src/profile/model';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { SaveRepository } from '../../../src/storage/repository';
import { FakeStorage, fixture } from './fixtures';
import { repositoryContract } from './repository-contract';

const gid = () => 'id1';

repositoryContract('LocalStorageRepository', (s) => new LocalStorageRepository(gid, () => s));
repositoryContract('MemoryRepository', (s) => new MemoryRepository(gid, {
  get: (k) => s.getItem(k), set: (k, v) => s.setItem(k, v), remove: (k) => s.removeItem(k),
}));

describe('LocalStorageRepository', () => {
  it('corrupt settings JSON yields defaults and leaves profiles intact', async () => {
    const s = new FakeStorage();
    s.setItem('bv.settings', '{corrupt');
    s.setItem('bv.identities', JSON.stringify([{ id: 'prof0001', name: 'A' }, { id: 'prof0002', name: 'B' }]));
    s.setItem('bv.activeProfile', 'prof0002');
    const repo = new LocalStorageRepository(gid, () => s);
    expect(await repo.loadSettings()).toEqual(defaultSettings());
    const p = await repo.loadProfiles();
    expect(p.profiles.map((x) => x.id)).toEqual(['prof0001', 'prof0002']);
    expect(p.activeId).toBe('prof0002');
  });
  it('loadSettings is null when nothing is stored', async () => {
    expect(await new LocalStorageRepository(gid, () => new FakeStorage()).loadSettings()).toBeNull();
  });
  it('saveStreak/loadStreak round-trip per level', async () => {
    const store = new FakeStorage();
    const repo = new LocalStorageRepository(gid, () => store);
    expect(await repo.loadStreak(2)).toEqual({ cur: 0, best: 0 });
    await repo.saveStreak(2, { cur: 3, best: 5 });
    await repo.saveStreak(1, { cur: 1, best: 1 });
    expect(await repo.loadStreak(2)).toEqual({ cur: 3, best: 5 });
    expect(await repo.loadStreak(1)).toEqual({ cur: 1, best: 1 });
    expect(await repo.loadStreak(0)).toEqual({ cur: 0, best: 0 });
  });
  it('writes the legacy keys; empty active id is the empty string', async () => {
    const s = new FakeStorage();
    const repo = new LocalStorageRepository(gid, () => s);
    await repo.saveProfiles([], null);
    await repo.saveSettings(defaultSettings(), []);
    expect(Object.keys(s.dump()).sort()).toEqual(['bv.activeProfile', 'bv.identities', 'bv.settings', 'bv.tourPlayers']);
    expect(s.getItem('bv.activeProfile')).toBe('');
  });
  it('migration writes identities + one stats key per profile and leaves the nested sources byte-identical', async () => {
    const s = new FakeStorage();
    const nested = fixture('profiles-two.json'), single = fixture('legacy-single-profile.json');
    s.setItem('bv.profiles', nested); s.setItem('bv.profile', single); s.setItem('bv.activeProfile', 'prof0002');
    const repo = new LocalStorageRepository(gid, () => s);
    const { profiles, activeId } = await repo.loadProfiles();
    expect(activeId).toBe('prof0002');
    expect(profiles.map(p => Object.keys(p).sort())).toEqual([['ball', 'ballEquipmentVersion', 'color', 'country', 'device', 'id', 'inventory', 'name', 'skin'], ['ball', 'ballEquipmentVersion', 'color', 'country', 'device', 'id', 'inventory', 'name', 'skin']]);
    expect(s.getItem('bv.profiles')).toBe(nested);
    expect(s.getItem('bv.profile')).toBe(single);
    expect(Object.keys(s.dump()).sort()).toEqual(['bv.activeProfile', 'bv.identities', 'bv.profile', 'bv.profiles', 'bv.stats.prof0001', 'bv.stats.prof0002']);
    expect((await repo.loadStats('prof0002')).games).toBe(5);
    expect((await repo.loadStats('prof0001')).games).toBe(0);
    // boot save never touches the frozen sources
    await repo.saveProfiles(profiles, activeId);
    expect(s.getItem('bv.profiles')).toBe(nested);
  });
  it('legacy single profile migrates with its generated id persisted', async () => {
    const s = new FakeStorage();
    s.setItem('bv.profile', fixture('legacy-single-profile.json'));
    const repo = new LocalStorageRepository(gid, () => s);
    const { profiles } = await repo.loadProfiles();
    expect(profiles[0].id).toBe('id1');
    expect(s.getItem('bv.profile')).not.toBeNull();
    expect((await repo.loadStats('id1')).games).toBe(3);
  });
  it('second load writes nothing; stats saved after the first load are not overwritten', async () => {
    const s = new FakeStorage();
    s.setItem('bv.profiles', fixture('profiles-two.json'));
    const repo = new LocalStorageRepository(gid, () => s);
    await repo.loadProfiles();
    const st = await repo.loadStats('prof0002');
    await repo.saveStats('prof0002', { ...st, games: 99 });
    const dump = s.dump();
    await repo.loadProfiles();
    expect(s.dump()).toEqual(dump);
    expect((await repo.loadStats('prof0002')).games).toBe(99);
  });
  it('failed migration (no marker) reruns from the untouched source', async () => {
    const s = new FakeStorage();
    s.setItem('bv.profiles', fixture('profiles-two.json'));
    let fail = true; const real = s.setItem.bind(s);
    s.setItem = (k: string, v: string) => { if (fail && k === 'bv.identities') throw new Error('quota'); real(k, v); };
    const repo = new LocalStorageRepository(gid, () => s);
    await repo.loadProfiles();
    expect(s.getItem('bv.identities')).toBeNull();
    fail = false;
    const r = await repo.loadProfiles();
    expect(r.profiles.map(p => p.id)).toEqual(['prof0001', 'prof0002']);
    expect(s.getItem('bv.identities')).not.toBeNull();
  });
  describe('partial stats-write failure during migration', () => {
    const setup = () => {
      const s = new FakeStorage();
      s.setItem('bv.profiles', fixture('profiles-two.json'));
      const ref = new FakeStorage();
      ref.setItem('bv.profiles', fixture('profiles-two.json'));
      const st = { fail: true }; const real = s.setItem.bind(s);
      s.setItem = (k: string, v: string) => { if (st.fail && k === 'bv.stats.prof0002') throw new Error('quota'); real(k, v); };
      return { s, ref, st };
    };
    it('boot-style saveProfiles does not commit the marker while the migration is pending; reload migrates with original numbers', async () => {
      const { s, ref, st } = setup();
      const repo = new LocalStorageRepository(gid, () => s);
      const { profiles, activeId } = await repo.loadProfiles();
      await repo.saveProfiles(profiles, activeId);
      expect(s.getItem('bv.identities')).toBeNull();
      st.fail = false;
      const expected = await new LocalStorageRepository(gid, () => ref).loadProfiles().then(() => new LocalStorageRepository(gid, () => ref).loadStats('prof0002'));
      const again = new LocalStorageRepository(gid, () => s);
      await again.loadProfiles();
      expect(await again.loadStats('prof0002')).toEqual(expected);
      expect(s.getItem('bv.identities')).not.toBeNull();
    });
    it('session shows the real stats while pending; saveProfiles commits once the write recovers', async () => {
      const { s, ref, st } = setup();
      const repo = new LocalStorageRepository(gid, () => s);
      const { profiles, activeId } = await repo.loadProfiles();
      const refRepo = new LocalStorageRepository(gid, () => ref);
      await refRepo.loadProfiles();
      expect(await repo.loadStats('prof0002')).toEqual(await refRepo.loadStats('prof0002'));
      st.fail = false;
      await repo.saveProfiles(profiles, activeId);
      expect(s.getItem('bv.identities')).not.toBeNull();
      expect(await new LocalStorageRepository(gid, () => s).loadStats('prof0002')).toEqual(await refRepo.loadStats('prof0002'));
    });
    it('legacy single profile keeps one generated id across a retry in the same session', async () => {
      const s = new FakeStorage();
      s.setItem('bv.profile', fixture('legacy-single-profile.json'));
      let n = 0; const st = { fail: true }; const real = s.setItem.bind(s);
      s.setItem = (k: string, v: string) => { if (st.fail && k.startsWith('bv.stats.')) throw new Error('quota'); real(k, v); };
      const repo = new LocalStorageRepository(() => `gen${++n}`, () => s);
      const { profiles, activeId } = await repo.loadProfiles();
      st.fail = false;
      await repo.saveProfiles(profiles, activeId);
      expect(Object.keys(s.dump()).filter(k => k.startsWith('bv.stats.'))).toEqual(['bv.stats.gen1']);
    });
  });
  it('nothing stored: loadProfiles returns empty and writes nothing', async () => {
    const s = new FakeStorage();
    expect(await new LocalStorageRepository(gid, () => s).loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect(s.dump()).toEqual({});
  });
  it('stats: absent/corrupt load as defaults; deleteStats removes only its key', async () => {
    const s = new FakeStorage();
    const repo = new LocalStorageRepository(gid, () => s);
    expect(await repo.loadStats('a')).toEqual(newProfileStats());
    s.setItem('bv.stats.a', '{bad');
    expect(await repo.loadStats('a')).toEqual(newProfileStats());
    await repo.saveStats('a', { ...newProfileStats(), games: 2 }); await repo.saveStats('b', newProfileStats());
    await repo.deleteStats('a');
    expect(Object.keys(s.dump())).toEqual(['bv.stats.b']);
  });
  it('MemoryRepository deleteStats removes the key', async () => {
    const mem = new MemoryRepository(gid);
    await mem.saveStats('a', newProfileStats()); await mem.deleteStats('a');
    expect(mem.dump()).toEqual({});
  });
  it('loadTourPlayers: null when absent or invalid, [] for an empty array', async () => {
    const s = new FakeStorage();
    const repo = new LocalStorageRepository(gid, () => s);
    expect(await repo.loadTourPlayers()).toBeNull();
    s.setItem('bv.tourPlayers', '{bad');
    expect(await repo.loadTourPlayers()).toBeNull();
    s.setItem('bv.tourPlayers', '[]');
    expect(await repo.loadTourPlayers()).toEqual([]);
  });
  it('never throws when storage throws', async () => {
    const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); }, removeItem() { throw new Error('x'); } } as unknown as Storage;
    const repo = new LocalStorageRepository(gid, () => bad);
    expect(await repo.loadSettings()).toBeNull();
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect(await repo.loadStreak(1)).toEqual({ cur: 0, best: 0 });
    await expect(repo.saveStreak(1, { cur: 1, best: 1 })).resolves.toEqual({ ok: false, reason: 'local' });
    expect(await repo.loadStats('a')).toEqual(newProfileStats());
    await expect(repo.saveStats('a', newProfileStats())).resolves.toEqual({ ok: false, reason: 'local' });
    await expect(repo.deleteStats('a')).resolves.toEqual({ ok: false, reason: 'local' });
  });
  it('survives a storage lookup that throws (blocked site storage)', async () => {
    const repo = new LocalStorageRepository(gid, () => { throw new DOMException('denied', 'SecurityError'); });
    expect(await repo.loadSettings()).toBeNull();
    await expect(repo.saveProfiles([], null)).resolves.toEqual({ ok: false, reason: 'local' });
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
  });
  it('MemoryRepository and LocalStorageRepository produce identical dumps for same inputs', async () => {
    const src = new FakeStorage();
    src.setItem('bv.profiles', fixture('profiles-two.json'));
    const { profiles } = await new LocalStorageRepository(gid, () => src).loadProfiles();
    const stats = await new LocalStorageRepository(gid, () => src).loadStats('prof0002');
    const s = new FakeStorage();
    const mem = new MemoryRepository(gid);
    for (const r of [new LocalStorageRepository(gid, () => s), mem] as SaveRepository[]) {
      await r.saveSettings({ ...defaultSettings(), level: 2, turbo: true }, [{ name: 'A', color: 'Rot', device: 'wasd', profileId: null }]);
      await r.saveProfiles(profiles, 'prof0001');
      await r.saveStreak(2, { cur: 1, best: 4 });
      await r.saveStats('prof0002', stats);
    }
    expect(Object.keys(mem.dump()).length).toBe(6);
    expect(mem.dump()).toEqual(s.dump());
  });
});
