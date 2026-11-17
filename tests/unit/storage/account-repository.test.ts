import { describe, expect, it, vi } from 'vitest';
import { AccountRepository, resolveSaves } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY, readAccountRoot } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import { KEYS } from '../../../src/storage/keys';
import { defaultSettings } from '../../../src/storage/settings-codec';
import { newProfileStats } from '../../../src/profile/model';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import type { Profile } from '../../../src/config/types';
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
  it('atomically adopts the whole collection and genuinely local input choices without modifying guest keys', async () => {
    const f = fixture(); const capture = await seed(f); const before = new Map(f.data);
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'secret', capture, transferPreferences: true })).toBe(true);
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
    expect((await f.repo.loadProfiles()).profiles[0].name).toBe('Guest');
    expect((await f.repo.loadStats('p')).games).toBe(3);
    expect((await f.repo.loadSettings())?.inputPreferences.choices['profile:p']).toEqual(['wasd']);
    expect(f.repo.state()?.dirty).toBe(false);
    expect(f.repo.state()?.deviceToken).toBe('secret');
    expect(f.data.has(ACCOUNT_STORE_KEY)).toBe(true);
  });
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
  it('rejects a selection if local edits changed the candidate while the server request was running', async () => {
    const f = fixture(); const capture = await seed(f);
    await f.guest.saveStats('p', { ...newProfileStats(), games: 9 });
    expect(await f.repo.activate({ accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'a', capture, transferPreferences: true })).toBe(false);
    expect(f.repo.scope).toBeNull(); expect((await f.guest.loadStats('p')).games).toBe(9);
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

it('sign-out deletes only the current account envelope, retains its binding and fences older tabs', async () => {
  const f = fixture(); await activate(f, 'a');
  const a = f.repo.root().accounts.a;
  const capture = await f.repo.capture();
  await f.repo.activate({ accountId: 'b', collection: capture.collection, revision: 2, deviceToken: 'token-b', capture, transferPreferences: false });
  f.repo.acknowledgeHydration('b', f.repo.epoch);
  const stale = f.make();
  const guest = [...f.data].filter(([key]) => key !== ACCOUNT_STORE_KEY);
  expect(await f.repo.signOut()).toBe(true);
  expect(f.repo.root()).toMatchObject({ scope: null, signedOut: true, accounts: { a }, accountDevices: { b: 'token-b' } });
  expect(f.repo.root().accounts).not.toHaveProperty('b');
  expect([...f.data].filter(([key]) => key !== ACCOUNT_STORE_KEY)).toEqual(guest);
  expect((await stale.saveStats('p', newProfileStats())).ok).toBe(false);
  expect(f.make().root().signedOut).toBe(true);
});

describe('936 one online save per account', () => {
  const save = (games: number, name = 'P') => [{ key: 'profile:p', body: { id: 'p', name }, updatedAt: 0 }, { key: 'stats:p', body: { games }, updatedAt: 0 }] as AccountCollection;
  const tombstones = [{ key: 'profile:p', body: null, updatedAt: 0 }] as AccountCollection;
  const played = (c: AccountCollection, games: number) => c.map(d => d.key.startsWith('stats:') ? { ...d, body: { ...(d.body as object), games } } : d);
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
  it('936 a guest with pending selection refuses sign-out until recovery completes', async () => {
    const f = fixture(); const local = await seed(f); await f.repo.stageSelection('a', local, save(10));
    const before = f.repo.root(); expect(await f.repo.signOut()).toBe(false); expect(f.repo.root()).toEqual(before);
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
  it('936 disabling cloud drops pending selection even when already disabled', async () => {
    const f = fixture(); const local = await seed(f); await f.repo.disableCloud();
    await f.repo.stageSelection('a', local, save(10)); expect(f.repo.root()).toHaveProperty('selection');
    expect(await f.repo.disableCloud()).toBe(true); expect(f.make().root()).not.toHaveProperty('selection');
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
    const valid = f.repo.root(); expect(readAccountRoot(f.kv)).toEqual(valid);
    for (const patch of [{ local: null }, { other: {} }, { accountId: '' }, { guest: { unrelated: 'data' } }, { dropGuest: 'yes' }, { shared: 'yes' }]) {
      f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, ...patch } }));
      expect(() => readAccountRoot(f.kv)).toThrow('account selection invalid');
    }
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, local: { ...local, generation: -1 } } }));
    expect(() => readAccountRoot(f.kv)).toThrow('account selection invalid');
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...valid, selection: { ...valid.selection, shared: true } }));
    expect(readAccountRoot(f.kv).selection?.shared).toBe(true);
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
  it('activate with dropGuest deletes the guest save after the commit; a failed commit keeps it', async () => {
    const f = fixture(); await f.guest.saveStreak(1, { cur: 2, best: 4 }); const capture = await seed(f);
    f.fail();
    expect(await f.repo.activate({ accountId: 'a', collection: played(capture.collection, 7), revision: 2, deviceToken: 'a', capture, transferPreferences: false, dropGuest: true })).toBe(false);
    expect((await f.guest.loadProfiles()).profiles.map(p => p.name)).toEqual(['Guest']);
    const g = fixture(); await g.guest.saveStreak(1, { cur: 2, best: 4 }); const kept = await seed(g);
    expect(await g.repo.activate({ accountId: 'a', collection: played(kept.collection, 7), revision: 2, deviceToken: 'a', capture: kept, transferPreferences: false, dropGuest: true })).toBe(true);
    expect((await g.guest.loadProfiles()).profiles).toEqual([]);
    expect((await g.guest.loadStats('p')).games).toBe(0);
    expect(await g.guest.loadStreak(1)).toEqual({ cur: 0, best: 0 });
    expect(g.repo.state()?.collection).toEqual(played(kept.collection, 7));
  });
  it('a tab alternative resolves locally: keeping the other replaces the save, keeping this one deletes the other', async () => {
    const f = fixture(); await activate(f); const stale = f.make(); await stale.loadProfiles();
    await f.repo.saveStats('p', { ...newProfileStats(), games: 5 });
    await stale.saveStats('p', { ...newProfileStats(), games: 8 });
    const state = f.make().state()!; expect(state.conflicts).toHaveLength(1);
    const id = state.conflicts[0].id, other = state.conflicts[0].collection;
    expect(await f.repo.resolveTabConflict(id, 'other', state.generation - 1)).toBe(false);
    expect(f.make().state()!.conflicts).toHaveLength(1);
    expect(await f.repo.resolveTabConflict(id, 'other', state.generation)).toBe(true);
    const after = f.make().state()!;
    expect(after.conflicts).toEqual([]); expect(after.collection).toEqual(other); expect(after.dirty).toBe(true);
    const g = fixture(); await activate(g); const old = g.make(); await old.loadProfiles();
    await g.repo.saveStats('p', { ...newProfileStats(), games: 5 }); await old.saveStats('p', { ...newProfileStats(), games: 8 });
    const mine = g.make().state()!;
    expect(await g.repo.resolveTabConflict(mine.conflicts[0].id, 'local', mine.generation)).toBe(true);
    expect(g.make().state()!.conflicts).toEqual([]); expect(g.make().state()!.collection).toEqual(mine.collection);
  });
});
