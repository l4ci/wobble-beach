import { describe, expect, it } from 'vitest';
import { LocalStorageRepository } from '../../../src/storage/local-storage-repository';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';
import type { SaveRepository } from '../../../src/storage/repository';
import { FakeStorage, fixture } from './fixtures';

const gid = () => 'id1';

describe('LocalStorageRepository', () => {
  it('corrupt settings JSON yields defaults and leaves profiles intact', async () => {
    const s = new FakeStorage();
    s.setItem('bv.settings', '{corrupt');
    s.setItem('bv.profiles', fixture('profiles-two.json'));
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
    expect(Object.keys(s.dump()).sort()).toEqual(['bv.activeProfile', 'bv.profiles', 'bv.settings', 'bv.tourPlayers']);
    expect(s.getItem('bv.activeProfile')).toBe('');
  });
  it('does not delete bv.profile after migration', async () => {
    const s = new FakeStorage();
    s.setItem('bv.profile', fixture('legacy-single-profile.json'));
    const repo = new LocalStorageRepository(gid, () => s);
    const { profiles, activeId } = await repo.loadProfiles();
    await repo.saveProfiles(profiles, activeId);
    expect(s.getItem('bv.profile')).not.toBeNull();
    expect(JSON.parse(s.getItem('bv.profiles')!)[0].name).toBe('Alt');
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
    const bad = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } } as unknown as Storage;
    const repo = new LocalStorageRepository(gid, () => bad);
    expect(await repo.loadSettings()).toBeNull();
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
    expect(await repo.loadStreak(1)).toEqual({ cur: 0, best: 0 });
    await expect(repo.saveStreak(1, { cur: 1, best: 1 })).resolves.toBeUndefined();
  });
  it('survives a storage lookup that throws (blocked site storage)', async () => {
    const repo = new LocalStorageRepository(gid, () => { throw new DOMException('denied', 'SecurityError'); });
    expect(await repo.loadSettings()).toBeNull();
    await expect(repo.saveProfiles([], null)).resolves.toBeUndefined();
    expect(await repo.loadProfiles()).toEqual({ profiles: [], activeId: null });
  });
  it('MemoryRepository and LocalStorageRepository produce identical dumps for same inputs', async () => {
    const src = new FakeStorage();
    src.setItem('bv.profiles', fixture('profiles-two.json'));
    const { profiles } = await new LocalStorageRepository(gid, () => src).loadProfiles();
    const s = new FakeStorage();
    const mem = new MemoryRepository(gid);
    for (const r of [new LocalStorageRepository(gid, () => s), mem] as SaveRepository[]) {
      await r.saveSettings({ ...defaultSettings(), level: 2, turbo: true, targetScore: 10 }, [{ name: 'A', color: 'Rot', device: 'wasd', profileId: null }]);
      await r.saveProfiles(profiles, 'prof0001');
      await r.saveStreak(2, { cur: 1, best: 4 });
    }
    expect(Object.keys(mem.dump()).length).toBe(5);
    expect(mem.dump()).toEqual(s.dump());
  });
});
