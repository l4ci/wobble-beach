import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserPushDevice, WORKER_READY_MS } from '../../../../src/app/push/device';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A registered worker that never becomes active. */
function stuck(subscription: unknown = null): void {
  vi.stubGlobal('PushManager', class {});
  vi.stubGlobal('Notification', { permission: 'granted' });
  vi.stubGlobal('navigator', {
    userAgent: 'x', serviceWorker: {
      getRegistration: async () => ({ pushManager: { getSubscription: async () => subscription } }),
      ready: new Promise(() => {}),
    },
  });
}

describe('push device', () => {
  it('reads and ends a subscription without waiting for the worker', async () => {
    const sub = { endpoint: 'e' };
    stuck(sub);
    await expect(browserPushDevice().current()).resolves.toBe(sub);
  });
  it('gives up a new subscription when the worker is not ready in time', async () => {
    vi.useFakeTimers();
    stuck();
    const failed = expect(browserPushDevice().subscribe('k')).rejects.toThrow('not ready');
    await vi.advanceTimersByTimeAsync(WORKER_READY_MS);
    await failed;
  });
});
