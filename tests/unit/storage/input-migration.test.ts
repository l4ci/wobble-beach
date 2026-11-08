import { describe, expect, it } from 'vitest';
import type { Profile } from '../../../src/config/types';
import { preferredInputs } from '../../../src/profile/input-selection';
import { KvRepository, type KeyValueStore } from '../../../src/storage/kv-repository';
import { defaultSettings } from '../../../src/storage/settings-codec';

const desktop = { hasFine: true, hasCoarse: false, hasTilt: false };
const mobile = { hasFine: false, hasCoarse: true, hasTilt: true };
const profile = (id: string, device: Profile['device'] = 'auto'): Profile => ({
  id, name: id, device, color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE',
  skin: { id: 'bumps', parts: [] }, inventory: ['bumps', 'ball:logo'],
});

function store(profiles: unknown = [profile('a')], settings: unknown = {}) {
  const data = new Map<string, string>([
    ['bv.identities', JSON.stringify(profiles)], ['bv.settings', JSON.stringify(settings)],
  ]);
  let writes = 0;
  let failAt = 0;
  const kv: KeyValueStore = {
    get: key => data.get(key) ?? null,
    set: (key, value) => {
      if (++writes === failAt) throw new Error('quota');
      data.set(key, value);
    },
    remove: key => { data.delete(key); },
  };
  return {
    data, kv, repository: () => new KvRepository(kv, () => 'new-id'),
    failWrite: (number: number) => { writes = 0; failAt = number; },
  };
}

async function preferences(repo: KvRepository) {
  const settings = await repo.loadSettings();
  expect(settings).not.toBeNull();
  return settings!.inputPreferences;
}

describe('local input preference migration', () => {
  it('does not complete input migration while the older nested profile migration cannot commit', async () => {
    const s = store();
    s.data.delete('bv.identities');
    s.data.set('bv.profiles', JSON.stringify([profile('legacy', 'arrows')]));
    s.failWrite(1); // the nested migration cannot save its stats, so identities are not committed
    expect(await s.repository().initializeInputs(desktop)).toEqual({ ok: false, reason: 'local' });
    expect((await preferences(s.repository())).version).toBe(0);
    s.failWrite(0);
    const recovered = s.repository();
    expect(await recovered.initializeInputs(mobile)).toEqual({ ok: true });
    expect((await preferences(recovered)).choices['profile:legacy']).toEqual(['arrows']);
  });

  it('expands old auto locally, preserves concrete unavailable choices, and cleans only profile input fields', async () => {
    const s = store([profile('a'), profile('b', 'arrows'), profile('c', 'tilt')], { devs: ['wasd', 'arrows'], tiltSensitivity: 8 });
    const repo = s.repository();
    expect(await repo.initializeInputs(desktop)).toEqual({ ok: true });
    const prefs = await preferences(repo);
    expect(prefs.version).toBe(2);
    expect(prefs.choices).toEqual({
      'profile:a': ['mouse'], 'profile:b': ['arrows'],
      'profile:c': ['tilt'], guest: ['wasd'],
    });
    expect(prefs.recovery).toEqual({ ...prefs.choices, 'profile:a': ['mouse', 'wasd', 'arrows', 'gamepad'] });
    const saved = JSON.parse(s.data.get('bv.identities')!);
    expect(saved.map((p: Record<string, unknown>) => p.id)).toEqual(['a', 'b', 'c']);
    expect(saved.every((p: Record<string, unknown>) => !Object.hasOwn(p, 'device'))).toBe(true);
    expect((await repo.loadSettings())!.tiltSensitivity).toBe(8);
    const before = new Map(s.data);
    expect(await s.repository().initializeInputs(mobile)).toEqual({ ok: true });
    expect(s.data).toEqual(before);
  });

  it('keeps valid existing choices ahead of raw legacy fields and rejects corrupt input entries', async () => {
    const s = store([
      profile('a', 'wasd'), { ...profile('b'), device: 'future-input' }, profile('c', 'auto'),
    ], {
      devs: ['invalid', 'arrows'],
      inputPreferences: { version: 0, choices: {
        'profile:a': ['gamepad'], 'profile:b': ['auto'], 'profile:c': [],
      }, recovery: { 'profile:a': ['mouse'] }, deleted: [] },
    });
    const repo = s.repository();
    expect(await repo.initializeInputs(mobile)).toEqual({ ok: true });
    const prefs = await preferences(repo);
    expect(prefs.choices).toEqual({ 'profile:a': ['gamepad'], 'profile:c': ['touch'] });
    expect(preferredInputs(prefs, 'b', mobile)).toEqual(['touch']);
    expect(preferredInputs(prefs, null, mobile)).toEqual(['touch']);
  });

  it.each([1, 2, 3])('recovers on a fresh repository after migration write %i fails', async failedWrite => {
    const s = store([profile('a', 'arrows')], { devs: ['wasd', 'arrows'] });
    s.failWrite(failedWrite);
    expect(await s.repository().initializeInputs(desktop)).toEqual({ ok: false, reason: 'local' });
    expect((await preferences(s.repository())).version).toBe(0);
    if (failedWrite < 3) expect(JSON.parse(s.data.get('bv.identities')!)[0].device).toBe('arrows');
    else expect(JSON.parse(s.data.get('bv.identities')!)[0]).not.toHaveProperty('device');
    s.failWrite(0);
    const recovered = s.repository();
    expect(await recovered.initializeInputs(mobile)).toEqual({ ok: true });
    const prefs = await preferences(recovered);
    expect(prefs.choices['profile:a']).toEqual(['arrows']);
    expect(prefs.choices.guest).toEqual(['wasd']);
    expect(prefs.version).toBe(2);
    expect(JSON.parse(s.data.get('bv.identities')!)[0]).not.toHaveProperty('device');
  });

  it.each([2, 3])('never revives a deleted identity from recovery after interrupted write %i', async failedWrite => {
    const s = store([profile('a', 'arrows')]);
    s.failWrite(failedWrite);
    expect(await s.repository().initializeInputs(desktop)).toEqual({ ok: false, reason: 'local' });
    s.failWrite(0);
    const repo = s.repository();
    expect(await repo.saveProfiles([], null)).toEqual({ ok: true });
    expect(await repo.saveProfiles([profile('a', 'arrows')], 'a')).toEqual({ ok: true });
    expect(await s.repository().initializeInputs(mobile)).toEqual({ ok: true });
    let prefs = await preferences(repo);
    expect(prefs.choices).not.toHaveProperty('profile:a');
    expect(prefs.recovery).not.toHaveProperty('profile:a');
    expect(preferredInputs(prefs, 'a', mobile)).toEqual(['touch']);
    expect(await repo.setInputSelection('a', ['gamepad'])).toEqual({ ok: true });
    expect(await s.repository().initializeInputs(mobile)).toEqual({ ok: true });
    prefs = await preferences(s.repository());
    expect(preferredInputs(prefs, 'a', mobile)).toEqual(['gamepad']);
  });

  it.each([{}, { devs: null }, { devs: ['invalid', 'arrows'] }])('does not invent a guest legacy preference from absent or invalid settings %j', async settings => {
    const s = store([], settings);
    const repo = s.repository();
    expect(await repo.initializeInputs(desktop)).toEqual({ ok: true });
    const prefs = await preferences(repo);
    expect(prefs.choices).toEqual({});
    expect(prefs.recovery).toEqual({});
    expect(preferredInputs(prefs, null, mobile)).toEqual(['touch']);
  });

  it('never treats decoder defaults as a legacy profile preference', async () => {
    const s = store([{ id: 'a', name: 'A' }, { ...profile('b'), device: null }], { devs: ['invalid', 'arrows'] });
    const repo = s.repository();
    expect(await repo.initializeInputs(desktop)).toEqual({ ok: true });
    const prefs = await preferences(repo);
    expect(prefs.choices).toEqual({});
    expect(prefs.recovery).toEqual({});
    expect(preferredInputs(prefs, 'a', mobile)).toEqual(['touch']);
  });

  it('keeps guest preferences separate from existing, newly created, and replacement identities', async () => {
    const s = store([profile('existing', 'arrows')], { devs: ['wasd', 'arrows'] });
    const repo = s.repository();
    await repo.initializeInputs(desktop);
    await repo.setInputSelection(null, ['mouse']);
    await repo.saveProfiles([profile('existing'), profile('new')], 'new');
    let prefs = await preferences(repo);
    expect(preferredInputs(prefs, null, desktop)).toEqual(['mouse']);
    expect(preferredInputs(prefs, 'existing', desktop)).toEqual(['arrows']);
    expect(preferredInputs(prefs, 'new', desktop)).toEqual(['wasd']);
    await repo.setInputSelection('new', ['gamepad']);
    await repo.saveProfiles([profile('existing')], 'existing');
    await repo.saveProfiles([profile('existing'), profile('replacement')], 'replacement');
    prefs = await preferences(s.repository());
    expect(preferredInputs(prefs, 'replacement', desktop)).toEqual(['wasd']);
    expect(prefs.choices).not.toHaveProperty('profile:new');
  });

  it('prevents stale general settings saves from resurrecting deleted or replacing current choices', async () => {
    const s = store([profile('a')]);
    const first = s.repository();
    const second = s.repository();
    await first.initializeInputs(desktop);
    await first.setInputSelection('a', ['wasd']);
    const stale = (await first.loadSettings())!;
    await second.deleteInputSelection('a');
    await second.setInputSelection(null, ['gamepad']);
    expect(await first.saveSettings({ ...stale, muted: true }, [])).toEqual({ ok: true });
    const current = (await second.loadSettings())!;
    expect(current.muted).toBe(true);
    expect(current.inputPreferences.choices).not.toHaveProperty('profile:a');
    expect(current.inputPreferences.recovery).not.toHaveProperty('profile:a');
    expect(current.inputPreferences.choices.guest).toEqual(['gamepad']);
  });

  it('coordinates concurrent initializations through the shared exclusive repository path', async () => {
    const s = store([profile('a')], defaultSettings());
    let queue: Promise<unknown> = Promise.resolve();
    const exclusive = <T>(fn: () => Promise<T>): Promise<T> => {
      const next = queue.then(fn);
      queue = next.catch(() => {});
      return next;
    };
    const first = new KvRepository(s.kv, () => 'first-id', exclusive);
    const second = new KvRepository(s.kv, () => 'second-id', exclusive);
    expect(await Promise.all([first.initializeInputs(desktop), second.initializeInputs(mobile)])).toEqual([{ ok: true }, { ok: true }]);
    expect((await preferences(second)).choices['profile:a']).toEqual(['mouse']);
    expect(JSON.parse(s.data.get('bv.identities')!)[0]).not.toHaveProperty('device');
  });

  it('re-encodes an old version-1 fixture as version 2 and keeps the removed alternatives locally', async () => {
    const v1 = { version: 1, choices: { guest: ['gamepad', 'arrows', 'mouse'], 'profile:a': ['wasd', 'touch'], 'profile:b': ['arrows'] }, recovery: {}, deleted: [] };
    const s = store([profile('a'), profile('b')], { tiltSensitivity: 8, inputPreferences: v1 });
    const repo = s.repository();
    expect(await repo.initializeInputs({ ...desktop, hasGamepadApi: true })).toEqual({ ok: true });
    const stored = JSON.parse(s.data.get('bv.settings')!);
    expect(stored.inputPreferences).toEqual({
      version: 2,
      choices: { guest: ['mouse'], 'profile:a': ['wasd'], 'profile:b': ['arrows'] },
      recovery: { guest: ['mouse', 'arrows', 'gamepad'], 'profile:a': ['wasd', 'touch'] },
      deleted: [],
    });
    expect(stored.tiltSensitivity).toBe(8);
    const before = new Map(s.data);
    expect(await s.repository().initializeInputs(mobile)).toEqual({ ok: true });
    expect(s.data).toEqual(before);
  });

  it('keeps the version-1 source when the migration write fails and converts on retry', async () => {
    const v1 = { version: 1, choices: { guest: ['wasd', 'mouse'] }, recovery: {}, deleted: [] };
    const s = store([], { inputPreferences: v1 });
    s.failWrite(1);
    expect(await s.repository().initializeInputs(desktop)).toEqual({ ok: false, reason: 'local' });
    expect((await preferences(s.repository())).choices.guest).toEqual(['mouse', 'wasd']);
    s.failWrite(0);
    expect(await s.repository().initializeInputs(desktop)).toEqual({ ok: true });
    expect((await preferences(s.repository())).choices.guest).toEqual(['mouse']);
  });
});
