import { describe, expect, it, vi } from 'vitest';
import { AccountRepository } from '../../../src/storage/account-repository';
import { ACCOUNT_STORE_KEY, accountPosition, disableCloudAt, guestCloudHeld, markCloudDisabled, readAccountRoot } from '../../../src/storage/account-root';
import { MemoryRepository } from '../../../src/storage/memory-repository';
import type { KeyValueStore } from '../../../src/storage/kv-repository';

/** Pins the account/cloud ownership rules that cross the storage and app layers, over an in-memory key-value store. */
function memKv(root?: unknown) {
  const data = new Map<string, string>(); if (root !== undefined) data.set(ACCOUNT_STORE_KEY, typeof root === 'string' ? root : JSON.stringify(root));
  const writes: string[] = [];
  const kv: KeyValueStore = { get: k => data.get(k) ?? null, set(k, v) { if (k === ACCOUNT_STORE_KEY) writes.push(v); data.set(k, v); }, remove: k => { data.delete(k); } };
  return { kv, data, writes };
}
const root = (patch: Record<string, unknown> = {}) => ({ version: 1, scope: null, epoch: 0, holdGuest: false, guestLinked: false, accounts: {}, ...patch });
const envelope = { collection: [], base: [], revision: 1, dirty: false, generation: 0, preferences: { version: 2, choices: {}, recovery: {}, deleted: [] }, activeId: null, deviceToken: 't', conflicts: [] };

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
