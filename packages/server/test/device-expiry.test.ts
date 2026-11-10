import { describe, expect, it, vi } from 'vitest';
import { startDeviceExpiry } from '../src/device-expiry';
import { memoryStore } from '../src/memory-store';
import { QuotaError } from '../src/store';

const DAY = 24 * 60 * 60 * 1000;

describe('unused device expiry', () => {
  it('deletes only old devices without documents or account, and frees their slot', async () => {
    let now = 1_000_000;
    const store = memoryStore(() => now);
    await store.createDevice('empty');
    const synced = await store.createDevice('synced');
    const tomb = await store.createDevice('tomb');
    await store.upsert(synced, [{ key: 'streak:2', body: { cur: 1, best: 1 }, updatedAt: 1 }]);
    await store.upsert(tomb, [{ key: 'streak:2', body: null, updatedAt: 1 }]);
    now += 10 * DAY;
    await store.createDevice('fresh');
    expect(await store.expireUnusedDevices(now - 5 * DAY)).toBe(1);
    expect(await store.deviceBySecretHash('empty')).toBeNull();
    for (const h of ['synced', 'tomb', 'fresh']) expect(await store.deviceBySecretHash(h)).not.toBeNull();
    // Three devices remain: a bound of 3 refuses, a bound of 4 admits one more.
    await expect(store.createDevice('x', 3)).rejects.toBeInstanceOf(QuotaError);
    await expect(store.createDevice('y', 4)).resolves.toBeTruthy();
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
