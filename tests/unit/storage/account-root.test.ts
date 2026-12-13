import { describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY, type AccountActivation } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { KEYS } from '../../../src/storage/keys';
import type { Profile } from '../../../src/config/types';
import { newProfileStats } from '../../../src/profile/model';
import { normalizeCollection } from '../../../src/storage/account-protocol';

/** Pins the account/cloud ownership rules that cross the storage and app layers, over an in-memory key-value store. */
function memKv(root?: unknown) {
  const data = new Map<string, string>(); if (root !== undefined) data.set(ACCOUNT_STORE_KEY, typeof root === 'string' ? root : JSON.stringify(root));
  const writes: string[] = [];
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set(k, v) { if (k === ACCOUNT_STORE_KEY) writes.push(v); data.set(k, v); }, remove: k => { data.delete(k); } };
  return { kv, data, writes };
}
const repo = (f: ReturnType<typeof memKv>) => new AccountRepository({ guest: new MemoryRepository(() => 'id', f.kv), kv: f.kv, exclusive: fn => fn(), genId: () => 'id', onWrite: vi.fn() });
const root = (patch: Record<string, unknown> = {}) => ({ version: 1, scope: null, epoch: 0, holdGuest: false, guestLinked: false, accounts: {}, ...patch });
const envelope = { collection: [], base: [], revision: 1, dirty: false, generation: 0, preferences: { version: 2, choices: {}, recovery: {}, deleted: [] }, activeId: null, deviceToken: 't', conflicts: [] };

describe('1134 narrow account cloud reads', () => {
  it('reads fresh cloud flags without exposing accounts or writing the root', () => {
    const f = memKv(root()); const r = repo(f), get = vi.spyOn(f.kv, 'get');
    const before = r.cloudState();
    expect(before).toEqual({ scope: null, epoch: 0, disabled: false, holdGuest: false, guestLinked: false, signedOut: false });
    expect(get.mock.calls).toEqual([[ACCOUNT_STORE_KEY]]);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, guestLinked: true, accounts: { a: envelope } })));
    expect(r.cloudState()).toEqual({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, guestLinked: true, signedOut: false });
    expect(before.scope).toBeNull(); expect(f.writes).toEqual([]);
  });
  it('reads a detached recovery pair and retains every staged recovery field', () => {
    const f = memKv(root()), r = repo(f); expect(r.pendingSelection()).toBeUndefined();
    const selection = { accountId: 'a', local: { collection: [], preferences: envelope.preferences, activeId: null, scope: null, epoch: 0, generation: 5 }, other: null, guest: { [KEYS.identities]: '[]' }, shared: true, dropGuest: true };
    const raw = JSON.stringify(root({ selection })); f.data.set(ACCOUNT_STORE_KEY, raw);
    expect(r.pendingSelection()).toEqual(selection);
    r.pendingSelection()!.local.generation++;
    expect(r.pendingSelection()?.local.generation).toBe(5);
    expect(f.data.get(ACCOUNT_STORE_KEY)).toBe(raw); expect(f.writes).toEqual([]);
  });
  it.each([
    ['cloud flags', (r: AccountRepository) => r.cloudState()],
    ['pending selection', (r: AccountRepository) => r.pendingSelection()],
    ['current bearer', (r: AccountRepository) => r.currentDeviceToken()],
    ['account bearer', (r: AccountRepository) => r.deviceToken('a')],
    ['retained binding', (r: AccountRepository) => r.hasDevice('a')],
  ])('propagates unreadable and invalid ownership from %s without writing', (_name, read) => {
    for (const invalid of ['{broken', root({ scope: 'missing' }), root({ disabled: 'yes' })]) {
      const f = memKv(invalid);
      expect(() => read(repo(f))).toThrow(); expect(f.writes).toEqual([]);
    }
  });
  it('withholds a disabled discovery bearer, prefers the live account, and reads the guest token only as fallback', () => {
    for (const [patch, expected, readsGuest] of [
      [{ disabled: true }, null, false],
      [{ disabled: true, scope: 'a', accounts: { a: envelope } }, null, false],
      [{ scope: 'a', accounts: { a: envelope } }, 't', false],
      [{ guestLinked: true, holdGuest: true }, 'guest', true],
      [{ accountDevices: { a: 'retained' } }, 'guest', true],
    ] as const) {
      const f = memKv(root(patch)); f.data.set(KEYS.syncToken, 'guest'); const r = repo(f), get = vi.spyOn(f.kv, 'get');
      expect(r.currentDeviceToken()).toBe(expected);
      expect(get.mock.calls).toEqual(readsGuest ? [[ACCOUNT_STORE_KEY], [KEYS.syncToken]] : [[ACCOUNT_STORE_KEY]]);
      expect(f.writes).toEqual([]);
    }
    expect(repo(memKv()).currentDeviceToken()).toBeNull();
  });
  it('finds the requested account binding before considering an unlinked guest token', () => {
    for (const [patch, expected, readsGuest] of [
      [{ accounts: { a: envelope }, accountDevices: { a: 'retained' }, guestLinked: true }, 't', false],
      [{ accountDevices: { a: 'retained' }, guestLinked: true }, 'retained', false],
      [{ guestLinked: true }, null, false],
      [{ accounts: { b: envelope } }, 'guest', true],
    ] as const) {
      const f = memKv(root(patch)); f.data.set(KEYS.syncToken, 'guest'); const r = repo(f), get = vi.spyOn(f.kv, 'get');
      expect(r.deviceToken('a')).toBe(expected);
      expect(get.mock.calls).toEqual(readsGuest ? [[ACCOUNT_STORE_KEY], [KEYS.syncToken]] : [[ACCOUNT_STORE_KEY]]);
      expect(f.writes).toEqual([]);
    }
    expect(repo(memKv()).deviceToken('a')).toBeNull();
  });
  it('reports only a retained own device binding and observes its removal', () => {
    const f = memKv(root({ accountDevices: { a: 'retained' } })), r = repo(f);
    expect(r.hasDevice('a')).toBe(true);
    expect(r.hasDevice('b')).toBe(false);
    expect(r.hasDevice('toString')).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root()));
    expect(r.hasDevice('a')).toBe(false); expect(f.writes).toEqual([]);
  });
});

describe('1134 account activation and sign-out seam', () => {
  const context = { genId: () => 'id', caps: { hasFine: true, hasCoarse: false, hasTilt: false }, inputMigrationFailed: false };
  async function guestSave() {
    const f = memKv(root());
    f.kv.keys = () => [...f.data.keys()];
    const guest = new MemoryRepository(context.genId, f.kv);
    const profile: Profile = { id: 'p', name: 'Guest', color: 'Orange', ball: 'ball:logo', ballEquipmentVersion: 2, country: 'DE', device: 'wasd', skin: { id: 'plain', parts: [] }, inventory: ['bumps', 'ball:logo', 'plain'] };
    await guest.saveProfiles([profile], 'p');
    await guest.saveStats('p', { ...newProfileStats(), games: 3, xp: 10 });
    await guest.initializeInputs(context.caps);
    await guest.setInputSelection('p', ['wasd']);
    f.data.set(KEYS.sync, 'deletion journal must survive'); f.data.set(KEYS.syncToken, 'guest-token');
    const r = repo(f);
    const capture = await r.capture();
    const activation: AccountActivation = { accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'secret', capture, transferPreferences: true };
    return { ...f, guest, activation, r };
  }

  it('atomically adopts the collection, local inputs and active profile, retaining all guest keys and the deletion journal', async () => {
    const f = await guestSave(), before = new Map(f.data);
    expect(await f.r.activate(f.activation)).toBe(true);
    expect(f.writes).toHaveLength(1);
    const stored = repo(f).root();
    expect(stored).toMatchObject({ scope: 'a', epoch: 1, holdGuest: true, guestLinked: false, signedOut: false, guestGeneration: f.activation.capture.generation + 1 });
    expect(stored.accounts.a).toEqual({ ...envelope, collection: f.activation.capture.collection, base: f.activation.capture.collection,
      generation: 1, activeId: 'p', deviceToken: 'secret', preferences: f.activation.capture.preferences });
    expect(stored.guestBaselines?.a).toEqual(expect.any(String));
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
  });

  it('with dropGuest, removes the guest save only after the commit', async () => {
    const f = await guestSave();
    await f.guest.saveStreak(1, { cur: 2, best: 4 }); f.activation.capture = await f.r.capture();
    expect(await f.r.activate({ ...f.activation, dropGuest: true })).toBe(true);
    expect((await f.guest.loadProfiles()).profiles).toEqual([]);
    expect((await f.guest.loadStats('p')).games).toBe(0);
    expect(await f.guest.loadStreak(1)).toEqual({ cur: 0, best: 0 });
    expect(repo(f).root().accounts.a.collection).toEqual(f.activation.collection);
  });

  it('leaves the complete guest save unchanged if the atomic activation write fails', async () => {
    const f = await guestSave(), before = [...f.data];
    f.kv.set = () => { throw new Error('quota'); };
    expect(await f.r.activate(f.activation)).toBe(false);
    expect([...f.data]).toEqual(before);
  });

  it('rejects changed candidates, stale pins and invalid revisions without persisting', async () => {
    const f = await guestSave();
    await f.guest.saveStats('p', { ...newProfileStats(), games: 9 });
    expect(await f.r.activate(f.activation)).toBe(false);
    f.activation.capture = await f.r.capture();
    expect(await f.r.activate({ ...f.activation, capture: { ...f.activation.capture, epoch: 1 } })).toBe(false);
    for (const revision of [0, NaN, 1.5]) expect(await f.r.activate({ ...f.activation, revision })).toBe(false);
    for (const patch of [{ scope: 'other', accounts: { other: envelope } }, { epoch: 1 }]) {
      f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root(patch)));
      expect(await f.r.activate(f.activation)).toBe(false);
    }
    expect(f.writes).toEqual([]); expect((await f.guest.loadStats('p')).games).toBe(9);
  });

  it('rejects activation after input migration fails', async () => {
    const f = await guestSave(), get = f.kv.get;
    f.kv.get = key => { if (key === KEYS.settings) throw new Error('unreadable'); return get(key); };
    expect((await f.r.initializeInputs(context.caps)).ok).toBe(false);
    f.kv.get = get;
    expect(await f.r.activate(f.activation)).toBe(false);
    expect(f.writes).toEqual([]);
  });

  it.each(['guest removal', 'activation commit'])('retains durable recovery through a failed %s, then restores the playable guest', async failure => {
    const f = await guestSave(), before = new Map(f.data), set = f.kv.set, remove = f.kv.remove;
    f.kv.remove = key => { if (failure === 'guest removal' && key === KEYS.stats('p')) throw new Error('quota'); remove(key); };
    f.kv.set = (key, value) => { if (failure === 'activation commit' && key === ACCOUNT_STORE_KEY && f.writes.length === 1) throw new Error('quota'); set(key, value); };
    expect(await f.r.activate({ ...f.activation, dropGuest: true })).toBe(false);
    expect(repo(f).root()).toMatchObject({ scope: null, epoch: 0, selection: { accountId: 'a', local: f.activation.capture } });
    expect(f.writes).toHaveLength(1);
    expect(f.data.get(KEYS.identities)).toBe('[]');
    f.kv.set = set; f.kv.remove = remove;
    expect(await repo(f).disableCloud()).toBe(true);
    expect(repo(f).root()).not.toHaveProperty('selection');
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
    expect((await f.guest.loadProfiles()).profiles[0].name).toBe('Guest');
    expect((await f.guest.loadStats('p')).games).toBe(3);
  });

  it.each([false, true])('forgets only the current envelope, retains its binding and guest baseline, and sets hold from guestLinked=%s', async guestLinked => {
    const f = await guestSave();
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 3, guestLinked, accounts: { a: envelope, b: { ...envelope, deviceToken: 'b' } } })));
    const before = new Map(f.data), r = repo(f);
    expect(await r.signOut()).toBe(true);
    const stored = repo(f).root();
    expect(stored).toMatchObject({ scope: null, epoch: 4, signedOut: true, holdGuest: guestLinked, accounts: { b: { ...envelope, deviceToken: 'b' } }, accountDevices: { a: 't' } });
    expect(stored.accounts).not.toHaveProperty('a'); expect(stored.guestBaselines?.a).toEqual(expect.any(String));
    expect(f.writes).toHaveLength(1);
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
    expect(await r.signOut()).toBe(true);
    expect(f.writes).toHaveLength(1);
  });

  it('refuses stale or pending sign-out and leaves disabled data alone', async () => {
    for (const patch of [{ scope: 'b', accounts: { b: envelope } }, { epoch: 3 }]) {
      const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope } })), r = repo(f);
      f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: envelope }, ...patch })));
      expect(await r.signOut()).toBe(false); expect(f.writes).toEqual([]);
    }
    for (const scope of [null, 'a']) {
      const local = { collection: [], preferences: envelope.preferences, activeId: null, scope, epoch: 2, generation: 0 };
      const f = memKv(root({ scope, epoch: 2, accounts: { a: envelope }, selection: { accountId: 'a', local, other: [], guest: scope === null ? {} : null } }));
      expect(await repo(f).signOut()).toBe(false); expect(f.writes).toEqual([]);
    }
    const f = memKv(root({ scope: 'a', epoch: 2, disabled: true, accounts: { a: envelope } }));
    expect(await repo(f).signOut()).toBe(true); expect(f.writes).toEqual([]);
  });

  it('fences writes before a failing sign-out storage operation', async () => {
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope } })), r = repo(f), get = f.kv.get;
    f.kv.get = key => { if (key !== ACCOUNT_STORE_KEY) throw new Error('unreadable'); return get(key); };
    expect(await r.signOut()).toBe(false);
    f.kv.get = get;
    expect((await r.saveStats('p', newProfileStats())).ok).toBe(false);
    expect(f.writes).toEqual([]); expect(r.root().scope).toBe('a');
  });
});

describe('1134 guest cloud hold', () => {
  it('is released only for a device that never linked, held, disabled or scoped the cloud', async () => {
    expect(AccountRepository.guestCloudHeld(memKv().kv)).toBe(false);
    expect(AccountRepository.guestCloudHeld(memKv(root()).kv)).toBe(false);
    expect(AccountRepository.guestCloudHeld(memKv(root({ holdGuest: true })).kv)).toBe(true);
    expect(AccountRepository.guestCloudHeld(memKv(root({ guestLinked: true })).kv)).toBe(true);
    expect(AccountRepository.guestCloudHeld(memKv(root({ disabled: true })).kv)).toBe(true);
    expect(AccountRepository.guestCloudHeld(memKv(root({ scope: 'a', accounts: { a: envelope } })).kv)).toBe(true);
  });
  it('fails closed on unreadable or invalid ownership state', async () => {
    expect(AccountRepository.guestCloudHeld(memKv('{broken').kv)).toBe(true);
    expect(AccountRepository.guestCloudHeld(memKv(root({ holdGuest: 'yes' })).kv)).toBe(true);
    expect(AccountRepository.guestCloudHeld(memKv(root({ scope: 'missing' })).kv)).toBe(true);
  });
  it('treats a root written before the disabled flag existed as enabled', async () => {
    expect(repo(memKv(root())).root().disabled).toBe(false);
  });
});

describe('1134 disabling the cloud', () => {
  it('sets disabled and the guest hold in one write and keeps every other field', async () => {
    const f = memKv(root({ guestLinked: true, epoch: 3 }));
    expect(await repo(f).disableCloud()).toBe(true);
    expect(f.writes).toHaveLength(1);
    expect(JSON.parse(f.writes[0])).toEqual({ ...root({ guestLinked: true, epoch: 3 }), disabled: true, holdGuest: true });
  });
  it('writes nothing when the root is already disabled and held without a pending selection', async () => {
    const f = memKv(root({ disabled: true, holdGuest: true }));
    expect(await repo(f).disableCloud()).toBe(true); expect(f.writes).toHaveLength(0);
  });
  it('drops a pending selection even when already disabled and held', async () => {
    const local = { collection: [], preferences: envelope.preferences, activeId: null, scope: 'a', epoch: 2, generation: 0 };
    const f = memKv(root({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, accounts: { a: envelope }, selection: { accountId: 'a', local, other: [], guest: null } }));
    expect(await repo(f).disableCloud()).toBe(true); expect(f.writes).toHaveLength(1);
    expect(repo(f).root()).not.toHaveProperty('selection');
  });
  it('creates the root for a device that never had one', async () => {
    const f = memKv();
    expect(await repo(f).disableCloud()).toBe(true);
    expect(JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!)).toEqual({ ...root(), disabled: true, holdGuest: true });
  });
  it('reports false and writes nothing for an unreadable root, and when the write fails', async () => {
    const bad = memKv('{broken'); expect(await repo(bad).disableCloud()).toBe(false); expect(bad.writes).toHaveLength(0);
    const failing = memKv(root()); failing.kv.set = () => { throw new Error('quota'); };
    expect(await repo(failing).disableCloud()).toBe(false);
  });
  it('keeps the account scope, so the device stays bound to its account', async () => {
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope } }));
    expect(await repo(f).disableCloud()).toBe(true);
    expect(repo(f).root()).toMatchObject({ scope: 'a', epoch: 2, disabled: true, holdGuest: true });
  });
});

describe('1134 holding the guest save', () => {
  it('sets holdGuest once and does not write again', async () => {
    const f = memKv(root()); const r = repo(f);
    await r.hold(); expect(repo(f).root().holdGuest).toBe(true); expect(f.writes).toHaveLength(1);
    await r.hold(); expect(f.writes).toHaveLength(1);
  });
  it('creates the root for a device that never had one', async () => {
    const f = memKv(); await repo(f).hold();
    expect(JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!)).toEqual({ ...root(), disabled: false, holdGuest: true });
  });
  it('rejects when the root is unreadable, so the caller can report a local error', async () => {
    await expect(repo(memKv('{broken')).hold()).rejects.toThrow();
  });
});

describe('1134 disabling for the scope a request left with', () => {
  it('disables while scope and epoch are unchanged', async () => {
    const f = memKv(root({ epoch: 4 })); const at = AccountRepository.position(f.kv);
    expect(at).toEqual({ scope: null, epoch: 4 });
    expect(await repo(f).disableCloudAt(at)).toBe(true); expect(repo(f).root().disabled).toBe(true);
  });
  it('judges a guest deletion response inside the shared storage lock', async () => {
    const f = memKv(root({ epoch: 4 })), at = AccountRepository.position(f.kv);
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    const exclusive = async <T>(run: () => Promise<T>): Promise<T> => { await ready; return run(); };
    const result = AccountRepository.disableCloudAt(f.kv, at, exclusive);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ epoch: 5 })));
    release();
    expect(await result).toBeNull();
    expect(repo(f).root()).toMatchObject({ epoch: 5, disabled: false, holdGuest: false });
    expect(f.writes).toEqual([]);
  });
  it('leaves the root alone once the epoch or scope moved on', async () => {
    const f = memKv(root({ epoch: 4 }));
    expect(await repo(f).disableCloudAt({ scope: null, epoch: 3 })).toBeNull();
    expect(await repo(f).disableCloudAt({ scope: 'a', epoch: 4 })).toBeNull();
    expect(f.writes).toHaveLength(0);
  });
});

describe('1134 transitions of the active account save', () => {
  const doc = (id: string, name: string) => ({ key: `profile:${id}`, body: { id, name }, updatedAt: 0 }) as never;
  const scoped = (env: Record<string, unknown> = {}, patch: Record<string, unknown> = {}) => memKv(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, ...env } }, ...patch }));
  const env = (f: ReturnType<typeof memKv>) => repo(f).root().accounts.a;

  it('acknowledges a push: new base and revision, outbox follows the difference', async () => {
    const mine = [doc('p1', 'x')], sent = [doc('p1', 'y')];
    const f = scoped({ collection: mine, dirty: true });
    expect(await repo(f).acknowledgePush(sent, 2, 0)).toBe(true);
    expect(env(f)).toMatchObject({ revision: 2, dirty: true });
    expect(await repo(f).acknowledgePush(env(f).collection, 3, 0)).toBe(true);
    expect(env(f).dirty).toBe(false);
  });
  describe('1533 a live write reply: the server owns the protected fields', () => {
    const save = (o: { gold: number; inventory?: string[]; name?: string; games?: number; claims?: Record<string, number> }) => normalizeCollection([
      { key: 'profile:p', body: { id: 'p', name: o.name ?? 'A', color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: o.inventory ?? ['plain'], skin: { id: 'plain', parts: [] } } },
      { key: 'stats:p', body: { ...newProfileStats(), games: o.games ?? 1, gold: o.gold, goldEarned: o.gold, ...(o.claims ? { achClaims: o.claims } : {}) } },
    ])!;
    const sent = save({ gold: 999 });
    const reply = save({ gold: 120, inventory: ['plain', 'color:Pink'], claims: { wins: 1 } });

    it('takes the reply\'s protected fields into every document unchanged since the push: the outbox is clean', async () => {
      const f = scoped({ collection: sent, dirty: true });
      expect(await repo(f).acknowledgePush(reply, 2, 0, { sent })).toBe(true);
      expect(env(f).collection, 'expected the reply\'s gold, items and claims in the local save').toEqual(reply);
      expect(env(f)).toMatchObject({ revision: 2, dirty: false, base: reply });
    });
    it('keeps a document the player changed after the push, and every field the server does not own', async () => {
      const changed = save({ gold: 999, games: 2 });
      const f = scoped({ collection: changed, dirty: true });
      // A reply whose unprotected `name` differs is not taken over: only the protected fields are.
      const renamed = save({ gold: 120, inventory: ['plain', 'color:Pink'], name: 'B' });
      expect(await repo(f).acknowledgePush(renamed, 2, 0, { sent })).toBe(true);
      const docs = new Map(env(f).collection.map(d => [d.key, d.body as Record<string, unknown>]));
      expect(docs.get('stats:p')).toMatchObject({ games: 2, gold: 999 });
      expect(docs.get('profile:p')).toMatchObject({ name: 'A', inventory: expect.arrayContaining(['color:Pink']) });
      expect(env(f).dirty).toBe(true);
    });
    it('1725 adopts the server\'s career step: a step the client raised falls back, a step the server raised arrives', async () => {
      const withStep = (gold: number, careerStep: number | null) => normalizeCollection(save({ gold }).map(d => (d.key === 'stats:p' && careerStep !== null ? { ...d, body: { ...(d.body as object), careerStep } } : d)))!;
      const steps = (f: ReturnType<typeof scoped>) => env(f).collection.find(d => d.key === 'stats:p')!.body as { careerStep?: number };
      const raised = withStep(999, 7);
      let f = scoped({ collection: raised, dirty: true });
      expect(await repo(f).acknowledgePush(withStep(120, 2), 2, 0, { sent: raised })).toBe(true);
      expect(steps(f).careerStep).toBe(2);
      f = scoped({ collection: raised, dirty: true });
      expect(await repo(f).acknowledgePush(withStep(120, null), 2, 0, { sent: raised })).toBe(true);
      expect(steps(f)).not.toHaveProperty('careerStep');
      const plain = withStep(999, null);
      f = scoped({ collection: plain, dirty: true });
      expect(await repo(f).acknowledgePush(withStep(120, 3), 2, 0, { sent: plain })).toBe(true);
      expect(steps(f).careerStep).toBe(3);
    });
    it('a shadow reply changes nothing in the local save', async () => {
      const f = scoped({ collection: sent, dirty: true });
      expect(await repo(f).acknowledgePush(reply, 2, 0)).toBe(true);
      expect(env(f).collection).toEqual(sent);
      expect(env(f).dirty).toBe(true);
    });
  });
  it('refuses an older revision, another scope or another epoch without writing', async () => {
    const f = scoped({ revision: 5 }), r = repo(f);
    expect(await r.acknowledgePush([], 4, 0)).toBe(false);
    for (const patch of [{ scope: 'b', accounts: { b: envelope } }, { epoch: 3 }, { scope: null }]) {
      f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: envelope }, ...patch })));
      expect(await r.acknowledgePush([], 6, 0)).toBe(false);
    }
    expect(f.writes).toHaveLength(0);
  });
  it('adopts an incoming save only when clean, current and not older', async () => {
    const next = [doc('p2', 'z')];
    expect(await repo(scoped({ dirty: true, collection: [doc('p1', 'x')] })).adoptIncoming(next, 2, 0)).toBe(false);
    expect(await repo(scoped({ generation: 3 })).adoptIncoming(next, 2, 2)).toBe(false);
    expect(await repo(scoped({ revision: 4 })).adoptIncoming(next, 3, 0)).toBe(false);
    const f = scoped({ collection: [doc('p1', 'x')], base: [doc('p1', 'x')], activeId: 'p1' });
    expect(await repo(f).adoptIncoming(next, 2, 0)).toBe(true);
    expect(env(f)).toMatchObject({ collection: next, base: next, revision: 2, generation: 1, activeId: 'p2', dirty: false });
    expect(repo(f).root().epoch).toBe(3);
    expect(env(f).preferences.deleted).toContain('profile:p1');
  });
  it('settles a tab conflict: other replaces the save and bumps the epoch, local keeps it', async () => {
    const mine = [doc('p1', 'x')], theirs = [doc('p2', 'z')], conflicts = [{ id: 'c', collection: theirs }];
    const keepOther = scoped({ collection: mine, base: mine, activeId: 'p1', conflicts });
    expect(await repo(keepOther).resolveTabConflict('c', 'other', 1)).toBe(false);
    expect(await repo(keepOther).resolveTabConflict('nope', 'other', 0)).toBe(false);
    expect(await repo(keepOther).resolveTabConflict('c', 'other', 0)).toBe(true);
    expect(env(keepOther)).toMatchObject({ collection: theirs, dirty: true, activeId: 'p2', generation: 1, conflicts: [] });
    expect(repo(keepOther).root().epoch).toBe(3);
    const keepLocal = scoped({ collection: mine, base: mine, conflicts });
    expect(await repo(keepLocal).resolveTabConflict('c', 'local', 0)).toBe(true);
    expect(env(keepLocal)).toMatchObject({ collection: mine, generation: 1, conflicts: [] });
    expect(repo(keepLocal).root().epoch).toBe(2);
  });
});

describe('1134 pending recovery selection', () => {
  const doc = (id: string, name: string) => ({ key: `profile:${id}`, body: { id, name }, updatedAt: 0 }) as never;
  const capture = (collection: unknown[], patch: Record<string, unknown> = {}) => ({ collection, preferences: envelope.preferences, activeId: 'p', scope: null, epoch: 0, generation: 0, ...patch }) as never;
  const guestKv = () => { const f = memKv(root()); f.kv.keys = () => [...f.data.keys()]; return f; };

  it('stages a guest pair once, then joins the same request and refuses a different one', async () => {
    const f = guestKv(); f.data.set(KEYS.activeProfile, 'p');
    const local = capture([]), other = [doc('o', 'Other')];
    expect(await repo(f).stageSelection('a', local, other)).toBe('created');
    expect(repo(f).root().selection).toMatchObject({ accountId: 'a', local, other, guest: { [KEYS.activeProfile]: 'p' } });
    expect(repo(f).root().selection?.shared).toBeUndefined();
    expect(await repo(f).stageSelection('a', local, other)).toBe('joined');
    expect(repo(f).root().selection?.shared).toBe(true);
    expect(await repo(f).stageSelection('b', local, other)).toBe(false);
    expect(f.writes).toHaveLength(2);
  });
  it('refuses when the position moved or the save changed since the capture, writing nothing', async () => {
    const f = guestKv(), r = repo(f);
    expect(await repo(f).stageSelection('a', capture([], { generation: 4 }), null)).toBe(false);
    expect(await repo(f).stageSelection('a', capture([doc('x', 'X')]), null)).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ epoch: 1 })));
    expect(await r.stageSelection('a', capture([]), null)).toBe(false);
    expect(f.writes).toHaveLength(0);
  });
  it('stages an account save without guest keys', async () => {
    const e = { ...envelope, collection: [doc('p', 'Mine')], base: [doc('p', 'Mine')], generation: 2 };
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: e } }));
    expect(await repo(f).stageSelection('a', capture(repo(f).root().accounts.a.collection, { scope: 'a', epoch: 2, generation: 2 }), null)).toBe('created');
    expect(repo(f).root().selection?.guest).toBeNull();
  });
  it('advances: keeping the other save replaces the local candidate, keeping local only stages the next', async () => {
    const f = guestKv(); const local = capture([]);
    await repo(f).stageSelection('a', local, [doc('o', 'Other')]);
    const next = [doc('o', 'Third')];
    expect(await repo(f).advanceSelection('local', next)).toBe(true);
    expect(repo(f).root().selection).toMatchObject({ other: next, local: { generation: 0 } });
    expect(await repo(f).advanceSelection('other', next)).toBe(true);
    const sel = repo(f).root().selection!;
    expect(sel.local).toMatchObject({ collection: next, generation: 1, activeId: 'o' });
    expect(sel.dropGuest).toBe(true); expect(sel.guest).toEqual({ [KEYS.identities]: expect.any(String), [KEYS.activeProfile]: 'o' });
  });
  it('refuses to advance without a selection or from another position', async () => {
    const f = guestKv(), r = repo(f); expect(await r.advanceSelection('local', [])).toBe(false);
    await repo(f).stageSelection('a', capture([]), null);
    const stored = r.root(); f.data.set(ACCOUNT_STORE_KEY, JSON.stringify({ ...stored, epoch: 3 }));
    expect(await r.advanceSelection('local', [])).toBe(false);
  });
  it('cancels only an unshared selection of the same capture', async () => {
    const f = guestKv(); const local = capture([]);
    await repo(f).stageSelection('a', local, null);
    await repo(f).cancelSelection(capture([], { generation: 9 }));
    expect(repo(f).root().selection).toBeDefined();
    await repo(f).cancelSelection(local);
    expect(repo(f).root()).not.toHaveProperty('selection');
    await repo(f).stageSelection('a', local, null); await repo(f).stageSelection('a', local, null);
    await repo(f).cancelSelection(local);
    expect(repo(f).root().selection?.shared).toBe(true);
  });
});

describe('1134 commits through repository writes', () => {
  const scoped = (env: Record<string, unknown> = {}) => memKv(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, ...env } } }));
  const stats = (games: number) => ({ key: 'stats:p', body: { ...newProfileStats(), games }, updatedAt: 0 });

  it('reserves and persists a guest generation for each successful write', async () => {
    const f = memKv(root({ guestGeneration: 4 })), r = repo(f);
    expect((await r.saveStats('p', { ...newProfileStats(), games: 1 })).ok).toBe(true);
    expect((await r.capture()).generation).toBe(5);
    expect((await r.saveStats('p', { ...newProfileStats(), games: 2 })).ok).toBe(true);
    expect((await r.capture()).generation).toBe(6); expect(f.writes).toHaveLength(2);
    const fresh = repo(memKv(root())); await fresh.saveStats('p', newProfileStats());
    expect((await fresh.capture()).generation).toBe(1);
  });
  it('folds a write into the staged local candidate and its guest mirror in one commit', async () => {
    const local = { collection: [], preferences: envelope.preferences, activeId: null, scope: null, epoch: 0, generation: 3 };
    const f = memKv(root({ selection: { accountId: 'a', local, other: null, guest: { [KEYS.identities]: '[]' } } })), r = repo(f);
    expect((await r.saveStats('p', { ...newProfileStats(), games: 4 })).ok).toBe(true);
    const sel = r.pendingSelection()!;
    expect(sel.local).toMatchObject({ generation: 4, collection: [expect.objectContaining({ key: 'stats:p', body: expect.objectContaining({ games: 4 }) })] });
    expect(JSON.parse(sel.guest![KEYS.stats('p')])).toMatchObject({ games: 4 }); expect(f.writes).toHaveLength(1);
  });
  it('keeps tombstones of the staged candidate that a write did not return', async () => {
    const tomb = { key: 'profile:gone', body: null, updatedAt: 1 };
    const local = { collection: [tomb], preferences: envelope.preferences, activeId: null, scope: 'a', epoch: 2, generation: 0 };
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope }, selection: { accountId: 'a', local, other: null, guest: null } })), r = repo(f);
    expect((await r.saveStats('p', { ...newProfileStats(), games: 4 })).ok).toBe(true);
    expect(r.pendingSelection()!.local.collection.map(d => d.key)).toEqual(['profile:gone', 'stats:p']);
  });
  it('saves a changed collection, generation and dirty flag atomically', async () => {
    const f = scoped(), r = repo(f);
    expect((await r.saveStats('p', { ...newProfileStats(), games: 4 })).ok).toBe(true);
    expect(r.state()).toMatchObject({ generation: 1, dirty: true, collection: [expect.objectContaining({ key: 'stats:p' })] });
    expect(f.writes).toHaveLength(1);
  });
  it('leaves generation and dirty alone when only the active preference changed', async () => {
    const f = scoped(), r = repo(f);
    expect((await r.saveProfiles([], 'q')).ok).toBe(true);
    expect(r.state()).toMatchObject({ generation: 0, dirty: false, activeId: 'q' });
  });
  it('parks stale progress as a durable alternative without replacing the live save', async () => {
    const old = stats(1), current = stats(2), f = scoped({ collection: [old], base: [old] }), r = repo(f);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, collection: [current], base: [current] } } })));
    expect((await r.saveStats('p', { ...newProfileStats(), games: 3 })).ok).toBe(true);
    expect(r.state()).toMatchObject({ generation: 1, collection: [expect.objectContaining({ body: expect.objectContaining({ games: 2 }) })] });
    expect(r.state()!.conflicts).toEqual([{ id: 'id-0', collection: [expect.objectContaining({ body: expect.objectContaining({ games: 3 }) })] }]);
    expect(f.writes).toHaveLength(1);
  });
  it('writes subsequent progress into the same pending alternative', async () => {
    const old = stats(1), current = stats(2), f = scoped({ collection: [old], base: [old] }), r = repo(f);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, collection: [current], base: [current] } } })));
    await r.saveStats('p', { ...newProfileStats(), games: 3 });
    expect((await r.saveStats('p', { ...newProfileStats(), games: 4 })).ok).toBe(true);
    expect(r.state()!.conflicts).toEqual([{ id: 'id-0', collection: [expect.objectContaining({ body: expect.objectContaining({ games: 4 }) })] }]);
    expect(r.state()!.collection[0]).toMatchObject({ body: { games: 2 } });
  });
});
