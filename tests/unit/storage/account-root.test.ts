import { describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY, acknowledgePush, adoptIncoming, resolveTabConflict, accountPosition, accountCloudState, accountDeviceToken, currentAccountDeviceToken, hasAccountDevice, pendingAccountSelection, disableCloudAt, guestCloudHeld, markCloudDisabled, readAccountRoot, stageSelection, advanceSelection, cancelSelection, commitSelectionWrite, reserveGuestGeneration, commitAccountWrite } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { KEYS } from '../../../src/storage/keys';
import { fromDocs } from '../../../src/storage/sync-docs';
import { activateAccount, captureGuestSave, signOutAccount, type AccountActivation } from '../../../src/storage/account-root';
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
const root = (patch: Record<string, unknown> = {}) => ({ version: 1, scope: null, epoch: 0, holdGuest: false, guestLinked: false, accounts: {}, ...patch });
const envelope = { collection: [], base: [], revision: 1, dirty: false, generation: 0, preferences: { version: 2, choices: {}, recovery: {}, deleted: [] }, activeId: null, deviceToken: 't', conflicts: [] };

describe('1134 narrow account cloud reads', () => {
  it('reads fresh cloud flags without exposing accounts or writing the root', () => {
    const f = memKv(root()); const get = vi.spyOn(f.kv, 'get');
    const before = accountCloudState(f.kv);
    expect(before).toEqual({ scope: null, epoch: 0, disabled: false, holdGuest: false, guestLinked: false });
    expect(get.mock.calls).toEqual([[ACCOUNT_STORE_KEY]]);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, guestLinked: true, accounts: { a: envelope } })));
    expect(accountCloudState(f.kv)).toEqual({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, guestLinked: true });
    expect(before.scope).toBeNull(); expect(f.writes).toEqual([]);
  });
  it('reads a detached recovery pair and retains every staged recovery field', () => {
    const f = memKv(root()); expect(pendingAccountSelection(f.kv)).toBeUndefined();
    const selection = { accountId: 'a', local: { collection: [], preferences: envelope.preferences, activeId: null, scope: null, epoch: 0, generation: 5 }, other: null, guest: { [KEYS.identities]: '[]' }, shared: true, dropGuest: true };
    const raw = JSON.stringify(root({ selection })); f.data.set(ACCOUNT_STORE_KEY, raw);
    expect(pendingAccountSelection(f.kv)).toEqual(selection);
    pendingAccountSelection(f.kv)!.local.generation++;
    expect(pendingAccountSelection(f.kv)?.local.generation).toBe(5);
    expect(f.data.get(ACCOUNT_STORE_KEY)).toBe(raw); expect(f.writes).toEqual([]);
  });
  it.each([
    ['cloud flags', (kv: KeyValueStore) => accountCloudState(kv)],
    ['pending selection', (kv: KeyValueStore) => pendingAccountSelection(kv)],
    ['current bearer', (kv: KeyValueStore) => currentAccountDeviceToken(kv)],
    ['account bearer', (kv: KeyValueStore) => accountDeviceToken(kv, 'a')],
    ['retained binding', (kv: KeyValueStore) => hasAccountDevice(kv, 'a')],
  ])('propagates unreadable and invalid ownership from %s without writing', (_name, read) => {
    for (const invalid of ['{broken', root({ scope: 'missing' }), root({ disabled: 'yes' })]) {
      const f = memKv(invalid);
      expect(() => read(f.kv)).toThrow(); expect(f.writes).toEqual([]);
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
      const f = memKv(root(patch)); f.data.set(KEYS.syncToken, 'guest'); const get = vi.spyOn(f.kv, 'get');
      expect(currentAccountDeviceToken(f.kv)).toBe(expected);
      expect(get.mock.calls).toEqual(readsGuest ? [[ACCOUNT_STORE_KEY], [KEYS.syncToken]] : [[ACCOUNT_STORE_KEY]]);
      expect(f.writes).toEqual([]);
    }
    expect(currentAccountDeviceToken(memKv().kv)).toBeNull();
  });
  it('finds the requested account binding before considering an unlinked guest token', () => {
    for (const [patch, expected, readsGuest] of [
      [{ accounts: { a: envelope }, accountDevices: { a: 'retained' }, guestLinked: true }, 't', false],
      [{ accountDevices: { a: 'retained' }, guestLinked: true }, 'retained', false],
      [{ guestLinked: true }, null, false],
      [{ accounts: { b: envelope } }, 'guest', true],
    ] as const) {
      const f = memKv(root(patch)); f.data.set(KEYS.syncToken, 'guest'); const get = vi.spyOn(f.kv, 'get');
      expect(accountDeviceToken(f.kv, 'a')).toBe(expected);
      expect(get.mock.calls).toEqual(readsGuest ? [[ACCOUNT_STORE_KEY], [KEYS.syncToken]] : [[ACCOUNT_STORE_KEY]]);
      expect(f.writes).toEqual([]);
    }
    expect(accountDeviceToken(memKv().kv, 'a')).toBeNull();
  });
  it('reports only a retained own device binding and observes its removal', () => {
    const f = memKv(root({ accountDevices: { a: 'retained' } }));
    expect(hasAccountDevice(f.kv, 'a')).toBe(true);
    expect(hasAccountDevice(f.kv, 'b')).toBe(false);
    expect(hasAccountDevice(f.kv, 'toString')).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root()));
    expect(hasAccountDevice(f.kv, 'a')).toBe(false); expect(f.writes).toEqual([]);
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
    const capture = captureGuestSave(f.kv, context.genId, 0);
    const activation: AccountActivation = { accountId: 'a', collection: capture.collection, revision: 1, deviceToken: 'secret', capture, transferPreferences: true };
    return { ...f, guest, activation };
  }
  const guestPosition = { scope: null, epoch: 0 };

  it('atomically adopts the collection, local inputs and active profile, retaining all guest keys and the deletion journal', async () => {
    const f = await guestSave(), before = new Map(f.data);
    expect(activateAccount(f.kv, guestPosition, f.activation, context)).toEqual({ scope: 'a', epoch: 1 });
    expect(f.writes).toHaveLength(1);
    const stored = readAccountRoot(f.kv);
    expect(stored).toMatchObject({ scope: 'a', epoch: 1, holdGuest: true, guestLinked: false, signedOut: false, guestGeneration: 1 });
    expect(stored.accounts.a).toEqual({ ...envelope, collection: f.activation.capture.collection, base: f.activation.capture.collection,
      generation: 1, activeId: 'p', deviceToken: 'secret', preferences: f.activation.capture.preferences });
    expect(stored.guestBaselines?.a).toEqual(expect.any(String));
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
  });

  it('with dropGuest, removes the guest save only after the commit', async () => {
    const f = await guestSave();
    await f.guest.saveStreak(1, { cur: 2, best: 4 }); f.activation.capture = captureGuestSave(f.kv, context.genId, 0);
    expect(activateAccount(f.kv, guestPosition, { ...f.activation, dropGuest: true }, context)).toEqual({ scope: 'a', epoch: 1 });
    expect((await f.guest.loadProfiles()).profiles).toEqual([]);
    expect((await f.guest.loadStats('p')).games).toBe(0);
    expect(await f.guest.loadStreak(1)).toEqual({ cur: 0, best: 0 });
    expect(readAccountRoot(f.kv).accounts.a.collection).toEqual(f.activation.collection);
  });

  it('leaves the complete guest save unchanged if the atomic activation write fails', async () => {
    const f = await guestSave(), before = [...f.data];
    f.kv.set = () => { throw new Error('quota'); };
    expect(() => activateAccount(f.kv, guestPosition, f.activation, context)).toThrow('quota');
    expect([...f.data]).toEqual(before);
  });

  it('rejects changed candidates, stale positions, incomplete migration and invalid revisions without persisting', async () => {
    const f = await guestSave();
    await f.guest.saveStats('p', { ...newProfileStats(), games: 9 });
    expect(activateAccount(f.kv, guestPosition, f.activation, context)).toBe(false);
    f.activation.capture = captureGuestSave(f.kv, context.genId, 0);
    expect(activateAccount(f.kv, { scope: 'other', epoch: 0 }, f.activation, context)).toBe(false);
    expect(activateAccount(f.kv, { scope: null, epoch: 1 }, f.activation, context)).toBe(false);
    expect(activateAccount(f.kv, guestPosition, { ...f.activation, capture: { ...f.activation.capture, epoch: 1 } }, context)).toBe(false);
    expect(activateAccount(f.kv, guestPosition, f.activation, { ...context, inputMigrationFailed: true })).toBe(false);
    for (const revision of [0, NaN, 1.5]) expect(activateAccount(f.kv, guestPosition, { ...f.activation, revision }, context)).toBe(false);
    expect(f.writes).toEqual([]); expect((await f.guest.loadStats('p')).games).toBe(9);
  });

  it.each(['guest removal', 'activation commit'])('retains durable recovery through a failed %s, then restores the playable guest', async failure => {
    const f = await guestSave(), before = new Map(f.data), set = f.kv.set, remove = f.kv.remove;
    f.kv.remove = key => { if (failure === 'guest removal' && key === KEYS.stats('p')) throw new Error('quota'); remove(key); };
    f.kv.set = (key, value) => { if (failure === 'activation commit' && key === ACCOUNT_STORE_KEY && f.writes.length === 1) throw new Error('quota'); set(key, value); };
    expect(() => activateAccount(f.kv, guestPosition, { ...f.activation, dropGuest: true }, context)).toThrow('quota');
    expect(readAccountRoot(f.kv)).toMatchObject({ scope: null, epoch: 0, selection: { accountId: 'a', local: f.activation.capture } });
    expect(f.writes).toHaveLength(1);
    expect(f.data.get(KEYS.identities)).toBe('[]');
    f.kv.set = set; f.kv.remove = remove;
    expect(markCloudDisabled(f.kv)).toBe(true);
    expect(readAccountRoot(f.kv)).not.toHaveProperty('selection');
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
    expect((await f.guest.loadProfiles()).profiles[0].name).toBe('Guest');
    expect((await f.guest.loadStats('p')).games).toBe(3);
  });

  it.each([false, true])('forgets only the current envelope, retains its binding and guest baseline, and sets hold from guestLinked=%s', async guestLinked => {
    const f = await guestSave();
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 3, guestLinked, accounts: { a: envelope, b: { ...envelope, deviceToken: 'b' } } })));
    const before = new Map(f.data), fenceWrites = vi.fn();
    expect(signOutAccount(f.kv, { scope: 'a', epoch: 3 }, { genId: context.genId, fenceWrites })).toEqual({ scope: null, epoch: 4 });
    const stored = readAccountRoot(f.kv);
    expect(stored).toMatchObject({ scope: null, epoch: 4, signedOut: true, holdGuest: guestLinked, accounts: { b: { ...envelope, deviceToken: 'b' } }, accountDevices: { a: 't' } });
    expect(stored.accounts).not.toHaveProperty('a'); expect(stored.guestBaselines?.a).toEqual(expect.any(String));
    expect(fenceWrites).toHaveBeenCalledOnce(); expect(f.writes).toHaveLength(1);
    for (const [key, value] of before) if (key !== ACCOUNT_STORE_KEY) expect(f.data.get(key)).toBe(value);
    expect(signOutAccount(f.kv, { scope: null, epoch: 4 }, { genId: context.genId, fenceWrites })).toBeNull();
    expect(fenceWrites).toHaveBeenCalledOnce(); expect(f.writes).toHaveLength(1);
  });

  it('refuses stale or pending sign-out, leaves disabled data alone, and fences before a failing storage operation', () => {
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope } })), fenceWrites = vi.fn(), ports = { genId: context.genId, fenceWrites };
    for (const at of [{ scope: 'b', epoch: 2 }, { scope: 'a', epoch: 1 }]) expect(signOutAccount(f.kv, at, ports)).toBe(false);
    const local = { collection: [], preferences: envelope.preferences, activeId: null, scope: 'a', epoch: 2, generation: 0 };
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: envelope }, selection: { accountId: 'a', local, other: [], guest: null } })));
    expect(signOutAccount(f.kv, { scope: 'a', epoch: 2 }, ports)).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ selection: { accountId: 'a', local: { ...local, scope: null, epoch: 0 }, other: [], guest: {} } })));
    expect(signOutAccount(f.kv, { scope: null, epoch: 0 }, ports)).toBe(false);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, disabled: true, accounts: { a: envelope } })));
    expect(signOutAccount(f.kv, { scope: 'a', epoch: 2 }, ports)).toBeNull();
    expect(fenceWrites).not.toHaveBeenCalled(); expect(f.writes).toEqual([]);
    f.data.set(ACCOUNT_STORE_KEY, JSON.stringify(root({ scope: 'a', epoch: 2, accounts: { a: envelope } })));
    f.kv.get = key => { if (key !== ACCOUNT_STORE_KEY) { expect(fenceWrites).toHaveBeenCalledOnce(); throw new Error('unreadable'); } return f.data.get(key)!; };
    expect(() => signOutAccount(f.kv, { scope: 'a', epoch: 2 }, ports)).toThrow('unreadable');
    expect(f.writes).toEqual([]); expect(readAccountRoot(f.kv).scope).toBe('a');
  });
});

describe('1134 guest cloud hold', () => {
  it('is released only for a device that never linked, held, disabled or scoped the cloud', () => {
    expect(guestCloudHeld(memKv().kv)).toBe(false);
    expect(guestCloudHeld(memKv(root()).kv)).toBe(false);
    expect(guestCloudHeld(memKv(root({ holdGuest: true })).kv)).toBe(true);
    expect(guestCloudHeld(memKv(root({ guestLinked: true })).kv)).toBe(true);
    expect(guestCloudHeld(memKv(root({ disabled: true })).kv)).toBe(true);
    expect(guestCloudHeld(memKv(root({ scope: 'a', accounts: { a: envelope } })).kv)).toBe(true);
  });
  it('fails closed on unreadable or invalid ownership state', () => {
    expect(guestCloudHeld(memKv('{broken').kv)).toBe(true);
    expect(guestCloudHeld(memKv(root({ holdGuest: 'yes' })).kv)).toBe(true);
    expect(guestCloudHeld(memKv(root({ scope: 'missing' })).kv)).toBe(true);
  });
  it('treats a root written before the disabled flag existed as enabled', () => {
    expect(readAccountRoot(memKv(root()).kv).disabled).toBe(false);
  });
});

describe('1134 disabling the cloud', () => {
  it('sets disabled and the guest hold in one write and keeps every other field', () => {
    const f = memKv(root({ guestLinked: true, epoch: 3 }));
    expect(markCloudDisabled(f.kv)).toBe(true);
    expect(f.writes).toHaveLength(1);
    expect(JSON.parse(f.writes[0])).toEqual({ ...root({ guestLinked: true, epoch: 3 }), disabled: true, holdGuest: true });
  });
  it('writes nothing when the root is already disabled and held without a pending selection', () => {
    const f = memKv(root({ disabled: true, holdGuest: true }));
    expect(markCloudDisabled(f.kv)).toBe(true); expect(f.writes).toHaveLength(0);
  });
  it('drops a pending selection even when already disabled and held', () => {
    const local = { collection: [], preferences: envelope.preferences, activeId: null, scope: 'a', epoch: 2, generation: 0 };
    const f = memKv(root({ scope: 'a', epoch: 2, disabled: true, holdGuest: true, accounts: { a: envelope }, selection: { accountId: 'a', local, other: [], guest: null } }));
    expect(markCloudDisabled(f.kv)).toBe(true); expect(f.writes).toHaveLength(1);
    expect(readAccountRoot(f.kv)).not.toHaveProperty('selection');
  });
  it('creates the root for a device that never had one', () => {
    const f = memKv();
    expect(markCloudDisabled(f.kv)).toBe(true);
    expect(JSON.parse(f.data.get(ACCOUNT_STORE_KEY)!)).toEqual({ ...root(), disabled: true, holdGuest: true });
  });
  it('reports false and writes nothing for an unreadable root, and when the write fails', () => {
    const bad = memKv('{broken'); expect(markCloudDisabled(bad.kv)).toBe(false); expect(bad.writes).toHaveLength(0);
    const failing = memKv(root()); failing.kv.set = () => { throw new Error('quota'); };
    expect(markCloudDisabled(failing.kv)).toBe(false);
  });
  it('keeps the account scope, so the device stays bound to its account', () => {
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope } }));
    expect(markCloudDisabled(f.kv)).toBe(true);
    expect(readAccountRoot(f.kv)).toMatchObject({ scope: 'a', epoch: 2, disabled: true, holdGuest: true });
  });
});

describe('1134 holding the guest save', () => {
  const repo = (f: ReturnType<typeof memKv>) => new AccountRepository({ guest: new MemoryRepository(() => 'id', f.kv), kv: f.kv, exclusive: fn => fn(), genId: () => 'id', onWrite: vi.fn() });
  it('sets holdGuest once and does not write again', async () => {
    const f = memKv(root()); const r = repo(f);
    await r.hold(); expect(readAccountRoot(f.kv).holdGuest).toBe(true); expect(f.writes).toHaveLength(1);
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
  it('disables while scope and epoch are unchanged', () => {
    const f = memKv(root({ epoch: 4 })); const at = accountPosition(f.kv);
    expect(at).toEqual({ scope: null, epoch: 4 });
    expect(disableCloudAt(f.kv, at)).toBe(true); expect(readAccountRoot(f.kv).disabled).toBe(true);
  });
  it('leaves the root alone once the epoch or scope moved on', () => {
    const f = memKv(root({ epoch: 4 }));
    expect(disableCloudAt(f.kv, { scope: null, epoch: 3 })).toBeNull();
    expect(disableCloudAt(f.kv, { scope: 'a', epoch: 4 })).toBeNull();
    expect(f.writes).toHaveLength(0);
  });
});

describe('1134 transitions of the active account save', () => {
  const doc = (id: string, name: string) => ({ key: `profile:${id}`, body: { id, name }, updatedAt: 0 }) as never;
  const scoped = (env: Record<string, unknown> = {}, patch: Record<string, unknown> = {}) => memKv(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, ...env } }, ...patch }));
  const at = { scope: 'a', epoch: 2 };
  const env = (f: ReturnType<typeof memKv>) => readAccountRoot(f.kv).accounts.a;

  it('acknowledges a push: new base and revision, outbox follows the difference', () => {
    const mine = [doc('p1', 'x')], sent = [doc('p1', 'y')];
    const f = scoped({ collection: mine, dirty: true });
    expect(acknowledgePush(f.kv, at, sent, 2)).toBe(true);
    expect(env(f)).toMatchObject({ revision: 2, dirty: true });
    expect(acknowledgePush(f.kv, at, env(f).collection, 3)).toBe(true);
    expect(env(f).dirty).toBe(false);
  });
  describe('1533 a live write reply: the server owns the protected fields', () => {
    const save = (o: { gold: number; inventory?: string[]; name?: string; games?: number; claims?: Record<string, number> }) => normalizeCollection([
      { key: 'profile:p', body: { id: 'p', name: o.name ?? 'A', color: 'Orange', ball: 0, country: 'DE', device: 'tilt', inventory: o.inventory ?? ['plain'], skin: { id: 'plain', parts: [] } } },
      { key: 'stats:p', body: { ...newProfileStats(), games: o.games ?? 1, gold: o.gold, goldEarned: o.gold, ...(o.claims ? { achClaims: o.claims } : {}) } },
    ])!;
    const sent = save({ gold: 999 });
    const reply = save({ gold: 120, inventory: ['plain', 'color:Pink'], claims: { wins: 1 } });

    it('takes the reply\'s protected fields into every document unchanged since the push: the outbox is clean', () => {
      const f = scoped({ collection: sent, dirty: true });
      expect(acknowledgePush(f.kv, at, reply, 2, { sent })).toBe(true);
      expect(env(f).collection, 'expected the reply\'s gold, items and claims in the local save').toEqual(reply);
      expect(env(f)).toMatchObject({ revision: 2, dirty: false, base: reply });
    });
    it('keeps a document the player changed after the push, and every field the server does not own', () => {
      const changed = save({ gold: 999, games: 2 });
      const f = scoped({ collection: changed, dirty: true });
      // A reply whose unprotected `name` differs is not taken over: only the protected fields are.
      const renamed = save({ gold: 120, inventory: ['plain', 'color:Pink'], name: 'B' });
      expect(acknowledgePush(f.kv, at, renamed, 2, { sent })).toBe(true);
      const docs = new Map(env(f).collection.map(d => [d.key, d.body as Record<string, unknown>]));
      expect(docs.get('stats:p')).toMatchObject({ games: 2, gold: 999 });
      expect(docs.get('profile:p')).toMatchObject({ name: 'A', inventory: expect.arrayContaining(['color:Pink']) });
      expect(env(f).dirty).toBe(true);
    });
    it('1725 adopts the server\'s career step: a step the client raised falls back, a step the server raised arrives', () => {
      const withStep = (gold: number, careerStep: number | null) => normalizeCollection(save({ gold }).map(d => (d.key === 'stats:p' && careerStep !== null ? { ...d, body: { ...(d.body as object), careerStep } } : d)))!;
      const steps = (f: ReturnType<typeof scoped>) => env(f).collection.find(d => d.key === 'stats:p')!.body as { careerStep?: number };
      const raised = withStep(999, 7);
      let f = scoped({ collection: raised, dirty: true });
      expect(acknowledgePush(f.kv, at, withStep(120, 2), 2, { sent: raised })).toBe(true);
      expect(steps(f).careerStep).toBe(2);
      f = scoped({ collection: raised, dirty: true });
      expect(acknowledgePush(f.kv, at, withStep(120, null), 2, { sent: raised })).toBe(true);
      expect(steps(f)).not.toHaveProperty('careerStep');
      const plain = withStep(999, null);
      f = scoped({ collection: plain, dirty: true });
      expect(acknowledgePush(f.kv, at, withStep(120, 3), 2, { sent: plain })).toBe(true);
      expect(steps(f).careerStep).toBe(3);
    });
    it('a shadow reply changes nothing in the local save', () => {
      const f = scoped({ collection: sent, dirty: true });
      expect(acknowledgePush(f.kv, at, reply, 2)).toBe(true);
      expect(env(f).collection).toEqual(sent);
      expect(env(f).dirty).toBe(true);
    });
  });
  it('refuses an older revision, another scope or another epoch without writing', () => {
    const f = scoped({ revision: 5 });
    expect(acknowledgePush(f.kv, at, [], 4)).toBe(false);
    expect(acknowledgePush(f.kv, { scope: 'b', epoch: 2 }, [], 6)).toBe(false);
    expect(acknowledgePush(f.kv, { scope: 'a', epoch: 1 }, [], 6)).toBe(false);
    expect(acknowledgePush(f.kv, { scope: null, epoch: 2 }, [], 6)).toBe(false);
    expect(f.writes).toHaveLength(0);
  });
  it('adopts an incoming save only when clean, current and not older', () => {
    const next = [doc('p2', 'z')];
    expect(adoptIncoming(scoped({ dirty: true, collection: [doc('p1', 'x')] }).kv, at, next, 2, 0)).toBe(false);
    expect(adoptIncoming(scoped({ generation: 3 }).kv, at, next, 2, 2)).toBe(false);
    expect(adoptIncoming(scoped({ revision: 4 }).kv, at, next, 3, 0)).toBe(false);
    const f = scoped({ collection: [doc('p1', 'x')], base: [doc('p1', 'x')], activeId: 'p1' });
    expect(adoptIncoming(f.kv, at, next, 2, 0)).toBe(true);
    expect(env(f)).toMatchObject({ collection: next, base: next, revision: 2, generation: 1, activeId: 'p2', dirty: false });
    expect(readAccountRoot(f.kv).epoch).toBe(3);
    expect(env(f).preferences.deleted).toContain('profile:p1');
  });
  it('settles a tab conflict: other replaces the save and bumps the epoch, local keeps it', () => {
    const mine = [doc('p1', 'x')], theirs = [doc('p2', 'z')], conflicts = [{ id: 'c', collection: theirs }];
    const keepOther = scoped({ collection: mine, base: mine, activeId: 'p1', conflicts });
    expect(resolveTabConflict(keepOther.kv, at, 'c', 'other', 1)).toBe(false);
    expect(resolveTabConflict(keepOther.kv, at, 'nope', 'other', 0)).toBe(false);
    expect(resolveTabConflict(keepOther.kv, at, 'c', 'other', 0)).toBe(true);
    expect(env(keepOther)).toMatchObject({ collection: theirs, dirty: true, activeId: 'p2', generation: 1, conflicts: [] });
    expect(readAccountRoot(keepOther.kv).epoch).toBe(3);
    const keepLocal = scoped({ collection: mine, base: mine, conflicts });
    expect(resolveTabConflict(keepLocal.kv, at, 'c', 'local', 0)).toBe(true);
    expect(env(keepLocal)).toMatchObject({ collection: mine, generation: 1, conflicts: [] });
    expect(readAccountRoot(keepLocal.kv).epoch).toBe(2);
  });
});

describe('1134 pending recovery selection', () => {
  const doc = (id: string, name: string) => ({ key: `profile:${id}`, body: { id, name }, updatedAt: 0 }) as never;
  const capture = (collection: unknown[], patch: Record<string, unknown> = {}) => ({ collection, preferences: envelope.preferences, activeId: 'p', scope: null, epoch: 0, generation: 0, ...patch }) as never;
  const guestAt = { scope: null, epoch: 0 };
  const guestKv = () => { const f = memKv(root()); f.kv.keys = () => [...f.data.keys()]; return f; };

  it('stages a guest pair once, then joins the same request and refuses a different one', () => {
    const f = guestKv(); f.data.set(KEYS.activeProfile, 'p');
    const local = capture([]), other = [doc('o', 'Other')];
    expect(stageSelection(f.kv, guestAt, 'a', local, other, () => 'id')).toBe('created');
    expect(readAccountRoot(f.kv).selection).toMatchObject({ accountId: 'a', local, other, guest: { [KEYS.activeProfile]: 'p' } });
    expect(readAccountRoot(f.kv).selection?.shared).toBeUndefined();
    expect(stageSelection(f.kv, guestAt, 'a', local, other, () => 'id')).toBe('joined');
    expect(readAccountRoot(f.kv).selection?.shared).toBe(true);
    expect(stageSelection(f.kv, guestAt, 'b', local, other, () => 'id')).toBe(false);
    expect(f.writes).toHaveLength(2);
  });
  it('refuses when the position moved or the save changed since the capture, writing nothing', () => {
    const f = guestKv();
    expect(stageSelection(f.kv, { scope: null, epoch: 1 }, 'a', capture([]), null, () => 'id')).toBe(false);
    expect(stageSelection(f.kv, guestAt, 'a', capture([], { generation: 4 }), null, () => 'id')).toBe(false);
    expect(stageSelection(f.kv, guestAt, 'a', capture([doc('x', 'X')]), null, () => 'id')).toBe(false);
    expect(f.writes).toHaveLength(0);
  });
  it('stages an account save without guest keys', () => {
    const e = { ...envelope, collection: [doc('p', 'Mine')], base: [doc('p', 'Mine')], generation: 2 };
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: e } }));
    expect(stageSelection(f.kv, { scope: 'a', epoch: 2 }, 'a', capture(readAccountRoot(f.kv).accounts.a.collection, { scope: 'a', epoch: 2, generation: 2 }), null, () => 'id')).toBe('created');
    expect(readAccountRoot(f.kv).selection?.guest).toBeNull();
  });
  it('advances: keeping the other save replaces the local candidate, keeping local only stages the next', () => {
    const f = guestKv(); const local = capture([]);
    stageSelection(f.kv, guestAt, 'a', local, [doc('o', 'Other')], () => 'id');
    const next = [doc('o', 'Third')];
    expect(advanceSelection(f.kv, guestAt, 'local', next)).toBe(true);
    expect(readAccountRoot(f.kv).selection).toMatchObject({ other: next, local: { generation: 0 } });
    expect(advanceSelection(f.kv, guestAt, 'other', next)).toBe(true);
    const sel = readAccountRoot(f.kv).selection!;
    expect(sel.local).toMatchObject({ collection: next, generation: 1, activeId: 'o' });
    expect(sel.dropGuest).toBe(true); expect(sel.guest).toEqual({ [KEYS.identities]: expect.any(String), [KEYS.activeProfile]: 'o' });
  });
  it('refuses to advance without a selection or from another position', () => {
    const f = guestKv(); expect(advanceSelection(f.kv, guestAt, 'local', [])).toBe(false);
    stageSelection(f.kv, guestAt, 'a', capture([]), null, () => 'id');
    expect(advanceSelection(f.kv, { scope: null, epoch: 3 }, 'local', [])).toBe(false);
  });
  it('cancels only an unshared selection of the same capture', () => {
    const f = guestKv(); const local = capture([]);
    stageSelection(f.kv, guestAt, 'a', local, null, () => 'id');
    expect(cancelSelection(f.kv, guestAt, capture([], { generation: 9 }))).toBe(false);
    expect(readAccountRoot(f.kv).selection).toBeDefined();
    expect(cancelSelection(f.kv, guestAt, local)).toBe(true);
    expect(readAccountRoot(f.kv)).not.toHaveProperty('selection');
    stageSelection(f.kv, guestAt, 'a', local, null, () => 'id'); stageSelection(f.kv, guestAt, 'a', local, null, () => 'id');
    expect(cancelSelection(f.kv, guestAt, local)).toBe(false);
    expect(readAccountRoot(f.kv).selection?.shared).toBe(true);
  });
});

describe('1134 commits of repository writes', () => {
  const doc = (id: string, name: string) => ({ key: `profile:${id}`, body: { id, name }, updatedAt: 0 }) as never;
  const mapOf = (docs: never[], active: string) => ({ ...fromDocs(docs), [KEYS.activeProfile]: active } as Record<string, string>);
  const scoped = (env: Record<string, unknown> = {}) => memKv(root({ scope: 'a', epoch: 2, accounts: { a: { ...envelope, ...env } } }));

  it('reserves guest generations one by one and persists each', () => {
    const f = memKv(root({ guestGeneration: 4 }));
    expect(reserveGuestGeneration(f.kv, readAccountRoot(f.kv))).toBe(5);
    expect(reserveGuestGeneration(f.kv, readAccountRoot(f.kv))).toBe(6);
    expect(readAccountRoot(f.kv).guestGeneration).toBe(6); expect(f.writes).toHaveLength(2);
    expect(reserveGuestGeneration(memKv(root()).kv, readAccountRoot(memKv(root()).kv))).toBe(1);
  });
  it('folds a write into the staged local candidate and its guest mirror', () => {
    const local = { collection: [], preferences: envelope.preferences, activeId: null, scope: null, epoch: 0, generation: 3 };
    const f = memKv(root({ selection: { accountId: 'a', local, other: null, guest: { [KEYS.identities]: '[]' } } }));
    const next = commitSelectionWrite(f.kv, readAccountRoot(f.kv), mapOf([doc('p', 'P')], 'p'));
    expect(next).toMatchObject({ generation: 4, activeId: 'p' });
    const sel = readAccountRoot(f.kv).selection!;
    expect(sel.local).toMatchObject({ generation: 4, activeId: 'p', collection: [expect.objectContaining({ key: 'profile:p' })] });
    expect(sel.guest).toMatchObject({ [KEYS.activeProfile]: 'p' }); expect(f.writes).toHaveLength(1);
  });
  it('keeps tombstones of the staged candidate that the write did not return', () => {
    const tomb = { key: 'profile:gone', body: null, updatedAt: 1 } as never;
    const local = { collection: [tomb], preferences: envelope.preferences, activeId: null, scope: 'a', epoch: 2, generation: 0 };
    const f = memKv(root({ scope: 'a', epoch: 2, accounts: { a: envelope }, selection: { accountId: 'a', local, other: null, guest: null } }));
    commitSelectionWrite(f.kv, readAccountRoot(f.kv), mapOf([doc('p', 'P')], 'p'));
    expect(readAccountRoot(f.kv).selection!.local.collection.map(d => d.key)).toEqual(['profile:gone', 'profile:p']);
  });
  it('saves a changed collection into the account: new generation, dirty against the base', () => {
    const f = scoped({ base: [], collection: [] });
    const out = commitAccountWrite(f.kv, readAccountRoot(f.kv), 'a', null, mapOf([doc('p', 'P')], 'p'), [], () => 'id');
    expect(out).toMatchObject({ conflict: false, before: [], generation: 1 });
    expect(readAccountRoot(f.kv).accounts.a).toMatchObject({ generation: 1, dirty: true, activeId: 'p', collection: [expect.objectContaining({ key: 'profile:p' })] });
  });
  it('leaves generation and dirty alone when only preferences changed', () => {
    const f = scoped();
    const out = commitAccountWrite(f.kv, readAccountRoot(f.kv), 'a', null, mapOf([], 'q'), [], () => 'id');
    expect(out).toMatchObject({ conflict: false, generation: 0 });
    expect(readAccountRoot(f.kv).accounts.a).toMatchObject({ generation: 0, dirty: false, activeId: 'q' });
  });
  it('parks a write that touches documents the tab never loaded as a durable alternative', () => {
    const f = scoped({ collection: [doc('p', 'Server')], base: [doc('p', 'Server')] });
    const out = commitAccountWrite(f.kv, readAccountRoot(f.kv), 'a', null, mapOf([doc('p', 'Mine')], 'p'), [doc('p', 'Stale')], () => 'g');
    expect(out).toMatchObject({ conflict: true, id: 'g-0' });
    const e = readAccountRoot(f.kv).accounts.a;
    expect(e).toMatchObject({ generation: 1, collection: [expect.objectContaining({ body: expect.objectContaining({ name: 'Server' }) })] });
    expect(e.conflicts).toEqual([{ id: 'g-0', collection: [expect.objectContaining({ body: expect.objectContaining({ name: 'Mine' }) })] }]);
  });
  it('writes into an already pending alternative instead of the account save', () => {
    const f = scoped({ collection: [doc('p', 'Server')], base: [doc('p', 'Server')], conflicts: [{ id: 'c', collection: [doc('p', 'Alt')] }] });
    const out = commitAccountWrite(f.kv, readAccountRoot(f.kv), 'a', 'c', mapOf([doc('p', 'Alt2')], 'p'), [doc('p', 'Alt')], () => 'unused');
    expect(out).toMatchObject({ conflict: true, id: 'c' });
    const e = readAccountRoot(f.kv).accounts.a;
    expect(e.conflicts).toHaveLength(1); expect(e.conflicts[0].collection[0]).toMatchObject({ body: { name: 'Alt2' } });
    expect(e.collection[0]).toMatchObject({ body: { name: 'Server' } });
  });
});
