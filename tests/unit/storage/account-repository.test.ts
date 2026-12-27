import { describe, expect, it, vi } from 'vitest';
import { AccountRepository, resolveSaves } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { KEYS } from '../../../src/storage/keys';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { newProfileStats } from '../../../src/profile/model';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { Profile, ProfileStats } from '../../../src/config/types';
import { FREE_ITEMS } from '../../../src/data/items';
import type { AccountCollection } from '@wobble/shared/protocol';

const profile = (id = 'p', name = 'Guest'): Profile => ({ id, name, color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'wasd', skin: { id: 'plain', parts: [] }, inventory: ['bumps', 'ball:logo', 'plain'] });
function fixture() {
  const data = new Map<string, string>(); let fail = false; let tail = Promise.resolve();
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set(k, v) { if (fail && k === ACCOUNT_STORE_KEY) throw new Error('quota'); data.set(k, v); }, remove: k => { data.delete(k); } };
  const exclusive = <T>(fn: () => Promise<T>): Promise<T> => { const next = tail.then(fn); tail = next.then(() => {}, () => {}); return next; };
  const guest = new MemoryRepository(() => 'id', kv);
  const repo = new AccountRepository({ guest, kv, exclusive, genId: () => 'id', onWrite: vi.fn() });
  return { repo, guest, data, kv, exclusive, fail: () => { fail = true; }, make: () => new AccountRepository({ guest, kv, exclusive, genId: () => 'id', onWrite() {} }) };
}
async function seed(f: ReturnType<typeof fixture>) {
  await f.guest.saveProfiles([profile()], 'p');
  await f.guest.saveStats('p', { ...newProfileStats(), games: 3, xp: 10 });
  await f.repo.initializeInputs!({ hasFine: true, hasCoarse: false, hasTilt: false });
  await f.guest.setInputSelection!('p', ['wasd']);
  await f.repo.loadProfiles();
  return f.repo.capture();
}
async function activate(f: ReturnType<typeof fixture>, accountId = 'a', local = true) {
  const capture = await seed(f);
  expect(await f.repo.activate({ accountId, collection: capture.collection, revision: 1, deviceToken: 'token-'+accountId, capture, transferPreferences: local })).toBe(true);
  f.repo.acknowledgeHydration(f.repo.scope, f.repo.epoch);
  return capture;
}

describe('223 atomic scoped account repository', () => {
  it('quota failure cannot switch data, input scope or outbox, and leaves the guest collection unchanged', async () => {
    const f = fixture(); const capture = await seed(f); const before = [...f.data]; f.fail();
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 's', capture, transferPreferences: true })).toBe(false);
    expect([...f.data]).toEqual(before); expect(f.repo.scope).toBeNull();
  });
  it('remote same-ID profiles never inherit guest preferences; account preferences stay local and isolated', async () => {
    const f = fixture(); await activate(f, 'a', false);
    expect((await f.repo.loadSettings())?.inputPreferences.choices['profile:p']).toBeUndefined();
    await f.repo.setInputSelection!('p', ['arrows']);
    const capture = await f.repo.capture();
    await f.repo.activate({ accountId: 'b', collection: capture.collection, revision: 1, deviceToken: 'b', capture, transferPreferences: false });
    f.repo.acknowledgeHydration('b', f.repo.epoch);
    expect((await f.repo.loadSettings())?.inputPreferences.choices['profile:p']).toBeUndefined();
    const root = JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!);
    expect(root.accounts.a.preferences.choices['profile:p']).toEqual(['arrows']);
    expect(JSON.stringify(root.accounts.a.collection)).not.toContain('device');
    expect(JSON.stringify(root.accounts.a.collection)).not.toContain('inputPreferences');
  });
  it('persists collection edits with their outbox generation in one write and preserves dirty changes after old acknowledgement', async () => {
    const f = fixture(); await activate(f);
    await f.repo.saveStats('p', { ...newProfileStats(), games: 5 });
    const sent = f.repo.state()!;
    await f.repo.saveStats('p', { ...newProfileStats(), games: 6 });
    await f.repo.acknowledgePush(sent.collection, 2, sent.generation);
    expect((await f.repo.loadStats('p')).games).toBe(6);
    expect(f.repo.state()).toMatchObject({ revision: 2, dirty: true });
    expect(f.repo.state()!.generation).toBeGreaterThan(sent.generation);
  });
  it('blocks old tabs after scope replacement and blocks the replacing app until hydration is acknowledged', async () => {
    const f = fixture(); await activate(f); const oldTab = f.make();
    const capture = await f.repo.capture();
    await f.repo.activate({ accountId: 'b', collection: capture.collection, revision: 1, deviceToken: 'b', capture, transferPreferences: false });
    expect((await oldTab.saveStats('p', newProfileStats())).ok).toBe(false);
    expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(false);
    expect(f.repo.acknowledgeHydration('a', f.repo.epoch)).toBe(false);
    expect(f.repo.acknowledgeHydration('b', f.repo.epoch)).toBe(true);
    expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(true);
  });
  it('invalidates deleted preference recovery and never revives it when a snapshot restores the profile ID', async () => {
    const f = fixture(); await activate(f); const original = f.repo.state()!.collection;
    await f.repo.saveProfiles([], null);
    const dirty = f.repo.state()!; await f.repo.acknowledgePush(dirty.collection, 2, dirty.generation);
    expect(await f.repo.adoptIncoming(original, 3, f.repo.state()!.generation)).toBe(true);
    expect((await f.repo.loadSettings())?.inputPreferences.choices['profile:p']).toBeUndefined();
    expect((await f.repo.loadSettings())?.inputPreferences.recovery['profile:p']).toBeUndefined();
    expect((await f.repo.loadSettings())?.inputPreferences.deleted).toContain('profile:p');
  });
  it('account settings save preserves the guest input map and global hardware settings without cloud dirty marks', async () => {
    const f = fixture(); await activate(f);
    const settings = (await f.repo.loadSettings()) ?? defaultSettings(); settings.tiltSensitivity = 8;
    const prior = f.repo.state()!.generation;
    await f.repo.saveSettings(settings, []);
    expect((await f.guest.loadSettings())?.tiltSensitivity).toBe(8);
    expect((await f.guest.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(['wasd']);
    expect(f.repo.state()!.generation).toBe(prior);
  });
  it('control bindings stay in the device settings blob and never enter an account, profile or sync document (#838)', async () => {
    const f = fixture(); await seed(f);
    const custom = async (code: string) => {
      const settings = (await f.repo.loadSettings()) ?? defaultSettings();
      settings.bindings.wasd.trigger = code; settings.bindings.pad.trigger = 7;
      expect((await f.repo.saveSettings(settings, [])).ok).toBe(true);
    };
    await custom('Numpad7');   // guest save: linking captures it into the account
    const capture = await f.repo.capture();
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'token-a', capture, transferPreferences: true })).toBe(true);
    f.repo.acknowledgeHydration(f.repo.scope, f.repo.epoch);
    await custom('Numpad8');   // account-scoped save
    await f.repo.saveStats('p', { ...newProfileStats(), games: 4 });   // a fresh account write after it
    expect(f.data.get(KEYS.settings)).toContain('"bindings"');
    expect(f.data.get(KEYS.settings)).toContain('Numpad8');
    const leaks = (v: unknown): boolean => { const j = JSON.stringify(v); return /bindings|Numpad[78]/.test(j); };
    expect(leaks(capture)).toBe(false);
    for (const [key, value] of f.data) if (key !== KEYS.settings) expect(leaks(value), key).toBe(false);
    expect(leaks(f.repo.state())).toBe(false);
    expect(leaks(await f.repo.capture())).toBe(false);
    expect(leaks(await f.repo.loadProfiles())).toBe(false);
  });
  it('loads persisted scope before bootstrap with its pending account copy', async () => {
    const f = fixture(); await activate(f); await f.repo.saveProfiles([profile('p', 'Account')], 'p');
    const reboot = f.make(); expect(reboot.scope).toBe('a'); expect((await reboot.loadProfiles()).profiles[0].name).toBe('Account');
    expect(f.data.get(KEYS.syncToken)).toBeUndefined();
    expect(JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!).accounts.a.dirty).toBe(true);
  });
  it('refuses linking after incomplete input migration and fails closed on corrupt account state', async () => {
    const f = fixture(); await f.guest.saveProfiles([profile()], 'p');
    const capture = await f.repo.capture();
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 's', capture, transferPreferences: true })).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, '{broken');
    expect((await f.make().saveStats('p', newProfileStats())).ok).toBe(false);
  });
});

describe('223 concurrent same-origin account edits', () => {
  it('retains stale edits as durable alternatives instead of silently overwriting newer persisted progress', async () => {
    const f = fixture(); await activate(f); const other = f.make();
    await f.repo.loadProfiles(); await other.loadProfiles();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 4 });
    expect((await other.saveStats('p', { ...newProfileStats(), games: 5 })).ok).toBe(true);
    expect((await f.repo.loadStats('p')).games).toBe(4);
    expect(f.make().state()?.conflicts[0].collection.find(doc => doc.key === 'stats:p')?.body).toMatchObject({ games: 5 });
    expect(other.unreadChanges()).toBe(true);
  });
  it('keeps subsequent completed progress in the same alternative and refuses to clear alternatives after a selection race', async () => {
    const f = fixture(); await activate(f); const other = f.make();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 4, xp: 20 });
    await other.saveStats('p', { ...newProfileStats(), games: 5, xp: 30 });
    const displayed = await f.repo.capture();
    await other.saveStats('p', { ...newProfileStats(), games: 6, xp: 40 });
    const reloaded = f.make();
    expect(reloaded.state()?.conflicts).toHaveLength(1);
    expect(reloaded.state()?.conflicts[0].collection.find(doc => doc.key === 'stats:p')?.body).toMatchObject({ games: 6, xp: 40 });
    expect((await reloaded.loadStats('p')).games).toBe(4);
    expect(await f.repo.activate({ accountId: 'a', collection: displayed.collection, revision: 2, deviceToken: 'token-a', capture: displayed, transferPreferences: false })).toBe(false);
    expect(f.make().state()?.conflicts).toHaveLength(1);
  });
  it('persists local inputs, active selection and input invalidation while keeping a competing result', async () => {
    const f = fixture(); await activate(f);
    await f.repo.saveProfiles([profile('p', 'One'), profile('q', 'Two')], 'p');
    const other = f.make(), loaded = await other.loadProfiles();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 4 });
    await other.saveStats('p', { ...newProfileStats(), games: 5 });
    expect(await other.setInputSelection!('p', ['arrows'])).toEqual({ ok: true });
    expect(await other.saveProfiles(loaded.profiles, 'q')).toEqual({ ok: true });
    const reloaded = f.make();
    expect((await reloaded.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(['arrows']);
    expect((await reloaded.loadProfiles()).activeId).toBe('q');
    expect((await reloaded.loadStats('p')).games).toBe(4);
    expect(reloaded.state()?.conflicts[0].collection.find(doc => doc.key === 'stats:p')?.body).toMatchObject({ games: 5 });
    expect(await other.deleteInputSelection!('p')).toEqual({ ok: true });
    const afterDelete = await f.make().loadSettings();
    expect(afterDelete?.inputPreferences.choices['profile:p']).toBeUndefined();
    expect(afterDelete?.inputPreferences.recovery['profile:p']).toBeUndefined();
    expect(afterDelete?.inputPreferences.deleted).toContain('profile:p');
    expect(f.make().state()?.conflicts[0].collection.find(doc => doc.key === 'stats:p')?.body).toMatchObject({ games: 5 });
  });
  it('reports a quota failure without replacing the winning collection or claiming the competing result is durable', async () => {
    const f = fixture(); await activate(f); const other = f.make();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 4 }); f.fail();
    expect((await other.saveStats('p', { ...newProfileStats(), games: 5 })).ok).toBe(false);
    expect((await f.make().loadStats('p')).games).toBe(4);
    expect(f.make().state()?.conflicts).toHaveLength(0);
  });
  it('composes different profile edits, but retains a stale edit to the same profile separately', async () => {
    const f = fixture(); await activate(f);
    await f.repo.saveProfiles([profile('p', 'One'), profile('q', 'Two')], 'p');
    const other = f.make();
    const a = await f.repo.loadProfiles(), b = await other.loadProfiles();
    a.profiles[0].name = 'First tab'; await f.repo.saveProfiles(a.profiles, 'p');
    b.profiles[1].name = 'Second tab'; expect((await other.saveProfiles(b.profiles, 'p')).ok).toBe(true);
    expect((await f.repo.loadProfiles()).profiles.map(p => p.name)).toEqual(['First tab', 'Second tab']);
    const stale = f.make(), fresh = f.make();
    const x = await stale.loadProfiles(), y = await fresh.loadProfiles();
    x.profiles[0].name = 'Newer'; await stale.saveProfiles(x.profiles, 'p');
    y.profiles[0].name = 'Stale'; expect((await fresh.saveProfiles(y.profiles, 'p')).ok).toBe(true);
    expect((await stale.loadProfiles()).profiles[0].name).toBe('Newer');
    expect(f.make().state()?.conflicts[0].collection.find(doc => doc.key === 'profile:p')?.body).toMatchObject({ name: 'Stale' });
  });
  it.each(['holdGuest', 'guestLinked', 'dirty', 'activeId', 'accounts'])('fails closed when persisted %s ownership metadata is invalid', async field => {
    const f = fixture(); await activate(f); const root = JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!);
    if (field === 'dirty' || field === 'activeId') root.accounts.a[field] = [];
    else root[field] = [];
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root));
    expect((await f.make().saveStats('p', newProfileStats())).ok).toBe(false);
  });
});

describe('2985 a profile change that goes back to the loaded value', () => {
  const look = (over: Partial<Profile> = {}): Profile => ({ ...profile(), inventory: [...profile().inventory, 'color:Orange', 'color:Blau'], ...over });
  const setup = async () => {
    const f = fixture(); await activate(f);
    await f.repo.saveProfiles([look(), look({ id: 'q', name: 'Second' })], 'p');
    const repo = f.make(); const [p, q] = (await repo.loadProfiles()).profiles;
    const stored = async (id = 'p') => (await f.make().loadProfiles()).profiles.find(x => x.id === id);
    return { f, repo, p, q, stored };
  };
  it.each([['color', 'Orange', 'Blau'], ['name', 'Guest', 'Renamed']] as const)('keeps %s after a change and the change back', async (field, first, middle) => {
    const { repo, p, q, stored } = await setup();
    expect(p[field]).toBe(first);
    expect(await repo.saveProfiles([{ ...p, [field]: middle }, q], 'p')).toEqual({ ok: true });
    expect((await stored())?.[field]).toBe(middle);
    expect(await repo.saveProfiles([p, q], 'p')).toEqual({ ok: true });
    expect((await stored())?.[field]).toBe(first);
  });
  it('keeps the change back when both saves start without waiting for each other', async () => {
    const { repo, p, q, stored } = await setup();
    await Promise.all([repo.saveProfiles([{ ...p, color: 'Blau' }, q], 'p'), repo.saveProfiles([p, q], 'p')]);
    expect((await stored())?.color).toBe('Orange');
  });
  it('removes a profile that was added after the load', async () => {
    const { repo, p, q, stored } = await setup();
    await repo.saveProfiles([p, q, { ...q, id: 'r', name: 'Third' }], 'p');
    expect((await stored('r'))?.name).toBe('Third');
    await repo.saveProfiles([p, q], 'p');
    expect(await stored('r')).toBeUndefined();
  });
  it('a failed save does not move the comparison: the next save still writes the change', async () => {
    const { f, repo, p, q, stored } = await setup();
    const set = f.kv.set; f.kv.set = () => { throw new Error('quota'); };
    expect((await repo.saveProfiles([{ ...p, color: 'Blau' }, q], 'p')).ok).toBe(false);
    f.kv.set = set;
    expect(await repo.saveProfiles([{ ...p, color: 'Blau' }, q], 'p')).toEqual({ ok: true });
    expect((await stored())?.color).toBe('Blau');
  });
  it('after an own save, a later save keeps what only another tab changed', async () => {
    const { f, repo, p, q, stored } = await setup();
    const mine: Profile = { ...p, color: 'Blau' };
    await repo.saveProfiles([mine, q], 'p');
    const other = f.make(), theirs = await other.loadProfiles();
    await other.saveProfiles(theirs.profiles.map(x => x.id === 'p' ? { ...x, name: 'Other tab' } : x), 'p');
    expect(await repo.saveProfiles([mine, { ...q, name: 'Mine' }], 'p')).toEqual({ ok: true });
    expect(await stored()).toMatchObject({ name: 'Other tab', color: 'Blau' });
    expect((await stored('q'))?.name).toBe('Mine');
    expect(f.make().state()?.conflicts).toEqual([]);
  });
  it('after the last profile was removed, a new one does not drop a profile another tab added', async () => {
    const { f, repo, q, stored } = await setup();
    await repo.saveProfiles([], null);
    const other = f.make(); await other.loadProfiles();
    await other.saveProfiles([{ ...q, id: 'r', name: 'Other tab' }], 'r');
    expect(await repo.saveProfiles([{ ...q, id: 's', name: 'Mine' }], 's')).toEqual({ ok: true });
    expect((await stored('r'))?.name).toBe('Other tab');
    expect((await stored('s'))?.name).toBe('Mine');
    expect(f.make().state()?.conflicts).toEqual([]);
  });
  it('a guest save keeps the change back as before', async () => {
    const f = fixture(); await f.guest.saveProfiles([look()], 'p');
    const [p] = (await f.repo.loadProfiles()).profiles;
    await f.repo.saveProfiles([{ ...p, color: 'Blau' }], 'p');
    await f.repo.saveProfiles([p], 'p');
    expect((await f.make().loadProfiles()).profiles[0].color).toBe('Orange');
  });
});

describe('223 recovery of another collection identity', () => {
  it('boots directly into a restored snapshot with different raw profile IDs and keeps its active profile', async () => {
    const f = fixture(); await activate(f); const current = await f.repo.capture();
    const other = [{ key: 'profile:other', body: { ...profile('other', 'Device B'), device: undefined }, updatedAt: 0 }];
    expect(await f.repo.activate({ accountId: 'a', collection: other as never, revision: 2, deviceToken: 'token-a', capture: current, transferPreferences: false })).toBe(true);
    const boot = f.make();
    expect(await boot.initializeInputs!({ hasFine: true, hasCoarse: false, hasTilt: false })).toEqual({ ok: true });
    const loaded = await boot.loadProfiles();
    expect(loaded.activeId).toBe('other'); expect(loaded.profiles[0].name).toBe('Device B');
    await boot.saveProfiles(loaded.profiles, loaded.activeId);
    expect((await boot.loadProfiles()).profiles[0].name).toBe('Device B');
  });
});

describe('single-device account preference migration', () => {
  it('reads an account saved with version 1 preferences, withholds readiness, and converts on initialization', async () => {
    const f = fixture(); await activate(f);
    const root = JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!);
    root.accounts.a.preferences = { version: 1, choices: { 'profile:p': ['gamepad', 'arrows', 'mouse'] }, recovery: {}, deleted: [] };
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root));
    const boot = f.make();
    expect(boot.inputsReady()).toBe(false);
    expect(await boot.initializeInputs!({ hasFine: true, hasCoarse: false, hasTilt: false, hasGamepadApi: true })).toEqual({ ok: true });
    expect(boot.inputsReady()).toBe(true);
    const prefs = (await boot.loadSettings())!.inputPreferences;
    expect(prefs.version).toBe(2);
    expect(prefs.choices['profile:p']).toEqual(['mouse']);
    expect(prefs.recovery['profile:p']).toEqual(['mouse', 'arrows', 'gamepad']);
    const saved = JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!);
    expect(saved.accounts.a.dirty).toBe(root.accounts.a.dirty);
    expect(saved.accounts.a.collection).toEqual(root.accounts.a.collection);
  });
});

describe('223 deletion boundary repository', () => {
  it('only a new device selected explicitly can clear disabled ownership metadata', async () => {
    const f = fixture(); await activate(f); expect(await f.repo.disableCloud()).toBe(true);
    const capture = await f.repo.capture();
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 2, deviceToken: 'token-a', capture, transferPreferences: false, reactivate: true })).toBe(false);
    expect(f.repo.root().disabled).toBe(true);
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 2, deviceToken: 'fresh-new-device', capture, transferPreferences: false, reactivate: true })).toBe(true);
    expect(f.repo.root().disabled).toBe(false);
  });
});

describe('223 explicit local input ownership adoption', () => {
  it('carries genuinely local choices into a new account only with that exact local collection choice', async () => {
    const f = fixture(); await activate(f); await f.repo.setInputSelection!('p', ['arrows']);
    const capture = await f.repo.capture();
    expect(await f.repo.activate({ accountId: 'new-account', collection: capture.collection, revision: 1, deviceToken: 'new-device', capture, transferPreferences: true })).toBe(true);
    expect((await f.repo.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(['arrows']);
    expect((await f.guest.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(['wasd']);
    expect(JSON.stringify(f.repo.state()?.collection)).not.toContain('arrows');
  });
});

describe('223 canonical snapshot stability', () => {
  it('input initialization preserves remote tombstones and does not invent dirty divergence after restore', async () => {
    const f = fixture(); const capture = await seed(f);
    const collection = [...capture.collection, { key: 'profile:removed', body: null, updatedAt: 0 }] as never;
    await f.repo.activate({ accountId: 'a', collection, revision: 1, deviceToken: 't', capture, transferPreferences: false });
    const boot = f.make(); await boot.initializeInputs!({ hasFine: true, hasCoarse: false, hasTilt: false });
    expect(boot.state()?.dirty).toBe(false);
    expect(boot.state()?.collection.find(doc => doc.key === 'profile:removed')?.body).toBeNull();
  });
});

it('sign-out updates the repository pin and fences older tabs until guest hydration', async () => {
  const f = fixture(); await activate(f, 'a');
  const capture = await f.repo.capture();
  await f.repo.activate({ accountId: 'b', collection: capture.collection, revision: 2, deviceToken: 'token-b', capture, transferPreferences: false });
  f.repo.acknowledgeHydration('b', f.repo.epoch);
  const stale = f.make();
  expect(await f.repo.signOut()).toBe(true);
  expect(f.repo.scope).toBeNull(); expect(f.repo.epoch).toBe(capture.epoch + 2);
  expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(false);
  expect(f.repo.acknowledgeHydration(null, f.repo.epoch)).toBe(true);
  expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(true);
  expect((await stale.saveStats('p', newProfileStats())).ok).toBe(false);
});

it('a failed sign-out commit keeps the pin and leaves repository writes fenced', async () => {
  const f = fixture(); await activate(f);
  const position = { scope: f.repo.scope, epoch: f.repo.epoch }, before = [...f.data];
  f.fail();
  expect(await f.repo.signOut()).toBe(false);
  expect({ scope: f.repo.scope, epoch: f.repo.epoch }).toEqual(position);
  expect([...f.data]).toEqual(before);
  // Restore storage: the refusal below must come from the repository fence, not quota.
  f.kv.set = (key, value) => { f.data.set(key, value); };
  expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(false);
  expect(f.repo.acknowledgeHydration(position.scope, position.epoch)).toBe(true);
  expect((await f.repo.saveStats('p', newProfileStats())).ok).toBe(true);
});

describe('936 one online save per account', () => {
  const save = (games: number, name = 'P') => [{ key: 'profile:p', body: { id: 'p', name }, updatedAt: 0 }, { key: 'stats:p', body: { games }, updatedAt: 0 }] as AccountCollection;
  const tombstones = [{ key: 'profile:p', body: null, updatedAt: 0 }] as AccountCollection;
  it.each([false, true])('936 refuses stale tab progress during pending selection (account scope: %s)', async account => {
    const f = fixture(); if (account) await activate(f); else await seed(f);
    const other = f.make(); await f.repo.loadProfiles(); await other.loadProfiles();
    const local = await f.repo.capture(); await f.repo.stageSelection('a', local, save(10));
    const originalOther = f.repo.root().selection!.other;
    expect((await f.repo.saveStats('p', { ...newProfileStats(), games: 4 })).ok).toBe(true);
    expect((await other.saveStats('p', { ...newProfileStats(), games: 5 })).ok).toBe(false);
    const reboot = f.make(); expect((await reboot.loadStats('p')).games).toBe(4);
    expect(reboot.root().selection?.other).toEqual(originalOther);
    const capture = await reboot.capture();
    expect(await reboot.activate({ accountId: 'a', collection: capture.collection, revision: 2, deviceToken: 'token-a', capture, transferPreferences: true })).toBe(true);
    expect((await f.make().loadStats('p')).games).toBe(4);
  });
  it.each(['local', 'other'] as const)('1002 disable after advancing a guest choice preserves the kept %s save', async keep => {
    const f = fixture(); const local = await seed(f);
    await f.repo.stageSelection('a', local, save(10, 'Account'));
    expect(await f.repo.advanceSelection(keep, save(20, 'Third'))).toBe(true);
    expect(await f.repo.disableCloud()).toBe(true);
    const reboot = f.make();
    expect((await reboot.loadProfiles()).profiles[0].name).toBe(keep === 'other' ? 'Account' : 'Guest');
    expect((await reboot.loadStats('p')).games).toBe(keep === 'other' ? 10 : 3);
    expect((await reboot.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(keep === 'other' ? undefined : ['wasd']);
    expect(reboot.root()).not.toHaveProperty('selection');
  });
  it.each([false, true])('936 disable preserves pending-only local progress (account scope: %s)', async account => {
    const f = fixture(); if (account) await activate(f); else await seed(f);
    await f.repo.loadProfiles(); const local = await f.repo.capture(); await f.repo.stageSelection('a', local, save(10));
    expect((await f.repo.saveStats('p', { ...newProfileStats(), games: 9, xp: 99 })).ok).toBe(true);
    expect(await f.repo.disableCloud()).toBe(true);
    const boot = f.make(); expect(boot.root()).not.toHaveProperty('selection');
    expect(await boot.loadStats('p')).toMatchObject({ games: 9, xp: 99 });
    expect((await boot.loadProfiles()).profiles[0].name).toBe('Guest');
  });
  it('936 failed guest preservation on disable retains the full pending save for retry', async () => {
    const f = fixture(); const local = await seed(f); await f.repo.stageSelection('a', local, save(10));
    await f.repo.saveStats('p', { ...newProfileStats(), games: 9 });
    f.data.set(KEYS.identities, '[]'); f.data.delete(KEYS.stats('p'));
    const set = f.kv.set; f.kv.set = (key, value) => { if (key === KEYS.stats('p')) throw new Error('quota'); set(key, value); };
    expect(await f.repo.disableCloud()).toBe(false);
    expect((await f.make().loadStats('p')).games).toBe(9);
    expect(f.make().root()).toHaveProperty('selection');
    f.kv.set = set; expect(await f.repo.disableCloud()).toBe(true);
    expect((await f.guest.loadProfiles()).profiles[0].name).toBe('Guest');
    expect((await f.guest.loadStats('p')).games).toBe(9);
    expect(f.make().root()).not.toHaveProperty('selection');
  });
  it.each([false, true])('936 pre-staging progress is not acknowledged by an unrelated stale-tab write (account scope: %s)', async account => {
    const f = fixture(); if (account) await activate(f); else await seed(f);
    const other = f.make(); await f.repo.loadProfiles(); await other.loadProfiles();
    const staleStats = await other.loadStats('p');
    expect((await f.repo.saveStats('p', { ...newProfileStats(), games: 9 })).ok).toBe(true);
    expect((await other.setInputSelection!('p', ['arrows'])).ok).toBe(true);
    const local = await f.repo.capture(); await f.repo.stageSelection('a', local, save(10));
    expect((await other.saveStats('p', { ...staleStats, games: 5 })).ok).toBe(false);
    expect((await f.make().loadStats('p')).games).toBe(9);
    await other.loadProfiles(); const fresh = await other.loadStats('p');
    expect((await other.saveStats('p', { ...fresh, games: 10 })).ok).toBe(true);
    expect((await f.make().loadStats('p')).games).toBe(10);
  });
  it('936 guest captures advance their generation after each successful local write', async () => {
    const f = fixture(); await seed(f); await f.repo.loadProfiles(); const before = await f.repo.capture();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 9 }); const after = await f.repo.capture();
    expect(after.generation).toBeGreaterThan(before.generation);
    await f.repo.stageSelection('a', after, save(10));
    await f.repo.saveStats('p', { ...newProfileStats(), games: 11 });
    expect((await f.repo.capture()).generation).toBeGreaterThan(after.generation);
  });
  it('936 a guest preference write does not load progress arriving while that write yields', async () => {
    const f = fixture(); await seed(f); const other = f.make(); await other.loadProfiles();
    const stale = await other.loadStats('p');
    await Promise.all([other.setInputSelection!('p', ['arrows']), f.repo.saveStats('p', { ...newProfileStats(), games: 9 })]);
    await other.setInputSelection!('p', ['wasd']);
    const local = await f.repo.capture(); await f.repo.stageSelection('a', local, save(10));
    expect((await other.saveStats('p', { ...stale, games: 5 })).ok).toBe(false);
    expect((await f.make().loadStats('p')).games).toBe(9);
  });
  it('936 selection codec round-trips valid recovery and rejects malformed metadata', async () => {
    const f = fixture(); const local = await seed(f); await f.repo.stageSelection('a', local, save(10));
    const valid = f.repo.root(); expect(f.repo.root()).toEqual(valid);
    for (const patch of [{ local: null }, { other: {} }, { accountId: '' }, { guest: { unrelated: 'data' } }, { dropGuest: 'yes' }, { shared: 'yes' }]) {
      f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, ...patch } }));
      expect(() => f.repo.root()).toThrow('account selection invalid');
    }
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, local: { ...local, generation: -1 } } }));
    expect(() => f.repo.root()).toThrow('account selection invalid');
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, shared: true } }));
    expect(f.repo.root().selection?.shared).toBe(true);
  });
  it('resolveSaves: equal saves acknowledge, an empty side takes the other, two saves with data conflict', () => {
    expect(resolveSaves(save(1), save(1), true)).toBe('equal');
    expect(resolveSaves(save(1), null, true)).toBe('adopt-local');
    expect(resolveSaves([], null, true)).toBe('adopt-local');
    expect(resolveSaves(save(1), [], true)).toBe('adopt-local');
    expect(resolveSaves(save(1), tombstones, true)).toBe('adopt-local');
    expect(resolveSaves(save(1), [], false)).toBe('adopt-local');
    expect(resolveSaves(save(1), tombstones, false)).toBe('adopt-local');
    expect(resolveSaves([], save(2), true)).toBe('adopt-account');
    expect(resolveSaves(tombstones, save(2), true)).toBe('adopt-account');
    expect(resolveSaves(save(1), save(2), true)).toBe('conflict');
    // Without unsynced local changes the account is simply newer.
    expect(resolveSaves(save(1), save(2), false)).toBe('adopt-account');
  });
  describe('2030 a save without progress counts as empty', () => {
    // A profile straight out of onboarding: only free items, fresh stats (with the quest state activation writes) and a streak of 0.
    const fresh = (id: string, name = 'New', stats: Partial<ProfileStats> = {}, extra: Partial<Profile> = {}) => [
      { key: `profile:${id}`, body: { ...profile(id, name), color: 'Grün', inventory: [...FREE_ITEMS], ...extra }, updatedAt: 1 },
      { key: `stats:${id}`, body: { ...newProfileStats(), inviteToken: 'tok', quests: { daily: { quests: [] } }, ...stats }, updatedAt: 1 },
      { key: 'streak:1', body: { cur: 0, best: 0 }, updatedAt: 1 },
    ] as AccountCollection;
    const played = (id: string) => fresh(id, 'Pro', { games: 3, wins: 2, gold: 40, xp: 120, goldEarned: 40 });
    it('AC-1: an empty device save takes the account save with progress', () => {
      expect(resolveSaves(fresh('d'), played('a'), true)).toBe('adopt-account');
    });
    it('AC-2: an empty account save keeps the device save with progress', () => {
      expect(resolveSaves(played('d'), fresh('a'), true)).toBe('adopt-local');
    });
    it('AC-3: two saves with progress still conflict', () => {
      expect(resolveSaves(played('d'), played('a'), true)).toBe('conflict');
    });
    it('AC-4: two saves without progress do not conflict', () => {
      expect(resolveSaves(fresh('d'), fresh('a', 'Other'), true)).not.toBe('conflict');
    });
    it('a chosen name, colour or look is no progress', () => {
      expect(resolveSaves(fresh('d', 'Named', {}, { color: 'Blau', skin: { id: 'bumps', parts: [] } }), played('a'), true)).toBe('adopt-account');
    });
    it.each<[string, Partial<ProfileStats>, Partial<Profile>]>([
      ['games', { games: 1 }, {}],
      ['gold', { gold: 5 }, {}],
      ['xp', { xp: 10 }, {}],
      ['earned gold', { goldEarned: 5 }, {}],
      ['a claim', { achClaims: { sun: 1 } }, {}],
      ['a career step', { careerStep: 1 }, {}],
      ['a level reward', { rewardLevel: 2 }, {}],
      ['an item', {}, { inventory: [...FREE_ITEMS, 'plain'] }],
    ])('%s counts as progress', (_, stats, extra) => {
      expect(resolveSaves(fresh('d', 'New', stats, extra), played('a'), true)).toBe('conflict');
      expect(resolveSaves(played('d'), fresh('a', 'New', stats, extra), true)).toBe('conflict');
    });
    it('a streak counts as progress', () => {
      const streak = fresh('d').map(doc => doc.key === 'streak:1' ? { ...doc, body: { cur: 1, best: 1 } } : doc) as AccountCollection;
      expect(resolveSaves(streak, played('a'), true)).toBe('conflict');
    });
  });
});
