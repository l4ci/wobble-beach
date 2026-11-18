import { describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY, acknowledgePush, adoptIncoming, resolveTabConflict, accountPosition, accountCloudState, accountDeviceToken, currentAccountDeviceToken, hasAccountDevice, pendingAccountSelection, disableCloudAt, guestCloudHeld, markCloudDisabled, readAccountRoot } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';
import { KEYS } from '../../../src/storage/keys';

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
    expect(disableCloudAt(f.kv, { scope: null, epoch: 3 })).toBe(false);
    expect(disableCloudAt(f.kv, { scope: 'a', epoch: 4 })).toBe(false);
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
