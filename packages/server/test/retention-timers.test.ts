import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_PURGE_INTERVAL_MS, startAuthPurge } from '../src/auth-store';
import { CONNECT_OUTCOME_PURGE_INTERVAL_MS, startConnectOutcomePurge } from '../src/connect-outcome-store';

// #3157: a period named on the privacy page ends without any new request.
describe('retention timers', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([
    ['sign-in data', AUTH_PURGE_INTERVAL_MS, (purge: (now: number) => Promise<void>, onError: (e: unknown) => void) => startAuthPurge({ purgeExpired: purge }, () => 7, onError)],
    ['connection results', CONNECT_OUTCOME_PURGE_INTERVAL_MS, (purge: (now: number) => Promise<void>, onError: (e: unknown) => void) => startConnectOutcomePurge({ purge }, () => 7, onError)],
  ])('purges %s at start and every hour until stopped', async (_name, interval, start) => {
    const purge = vi.fn<(now: number) => Promise<void>>().mockRejectedValueOnce(new Error('down')).mockResolvedValue(undefined);
    const onError = vi.fn();
    const stop = start(purge, onError);
    expect(purge).toHaveBeenCalledExactlyOnceWith(7);
    await vi.advanceTimersByTimeAsync(interval);
    expect(onError).toHaveBeenCalledOnce();
    expect(purge).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(interval);
    expect(purge).toHaveBeenCalledTimes(2);
  });
});
