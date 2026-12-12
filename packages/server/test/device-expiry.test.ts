import { memoryWorld } from '../src/memory-world';
import { describe, expect, it, vi } from 'vitest';
import { startDeviceExpiry } from '../src/device-expiry';
import { memoryStore } from '../src/memory-store';
import { DEFAULT_ACCOUNT_SAVE_LIMITS } from '../src/account-save-store';
import { QuotaError } from '../src/store';

const DAY = 24 * 60 * 60 * 1000;

describe('unused device expiry', () => {
  it('expires inactive guests including documents and tombstones, and frees their slots', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    await store.createDevice('empty');
    const synced = await store.createDevice('synced');
    const tomb = await store.createDevice('tomb');
    await store.upsert(synced, [{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    await store.upsert(tomb, [{ key: 'streak:2', body: null, updatedAt: 1 }]);
    now += 10 * DAY;
    await store.createDevice('fresh');
    expect(await store.expireUnusedDevices(now - 5 * DAY)).toBe(3);
    expect(await store.deviceBySecretHash('empty')).toBeNull();
    for (const h of ['synced', 'tomb']) expect(await store.deviceBySecretHash(h)).toBeNull();
    expect(await store.deviceBySecretHash('fresh')).not.toBeNull();
    expect(await store.current(synced, ['streak:2'])).toEqual([]);
    expect(await store.current(tomb, ['streak:2'])).toEqual([]);
    // One device remains.
    await expect(store.createDevice('x', 1)).rejects.toBeInstanceOf(QuotaError);
    await expect(store.createDevice('y', 2)).resolves.toBeTruthy();
  });

  it('renews inactivity on authenticated lookup, and preserves account-linked devices', async () => {
    let now = 1_000_000;
    const { store, auth } = memoryWorld(() => now);
    const linked = await store.createDevice('linked');
    await auth.issue({ hash: 'grant', email: 'linked@example.com', accountId: null, expiresAt: now + 1000, requestHash: 'r' }, now);
    const session = (await auth.redeem('grant', { hash: 'session', csrfHash: 'csrf', now, idleMs: DAY, absoluteMs: DAY, requestHash: 'r' }))!;
    const proof = { accountId: session.accountId, sessionHash: 'session', now: () => now };
    await store.accounts.select(proof, linked, { local: [], accountRevision: 0, deviceRevision: 0, choice: 'local' }, DEFAULT_ACCOUNT_SAVE_LIMITS);
    await store.createDevice('active');
    now += 10 * DAY;
    expect(await store.deviceBySecretHash('active')).not.toBeNull();
    expect(await store.expireUnusedDevices(now - 5 * DAY)).toBe(0);
    now += 6 * DAY;
    expect(await store.expireUnusedDevices(now - 5 * DAY)).toBe(1);
    expect(await store.deviceBySecretHash('active')).toBeNull();
    expect(await store.deviceBySecretHash('linked')).toBe(linked);
  });

  it('runs at start and then every hour, reports errors and stops', async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      const errors: unknown[] = [];
      const fail = new Error('db down');
      const store = { expireUnusedDevices: async (before: number) => { calls.push(before); if (calls.length === 2) throw fail; return 0; } };
      const stop = startDeviceExpiry(store, 30, () => 40 * DAY, e => errors.push(e));
      expect(calls).toEqual([10 * DAY]);
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(calls).toHaveLength(2);
      expect(errors).toEqual([fail]);
      stop();
      await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
      expect(calls).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });
});
