import { afterEach, expect, it, vi } from 'vitest';
import { memoryPlaytestStore, PLAYTEST_PURGE_INTERVAL_MS, startPlaytestPurge } from '../src/playtest-store';
import { playtestStoreContract } from './playtest-store-contract';
playtestStoreContract('memory', async maxRows => memoryPlaytestStore(maxRows));

afterEach(() => { vi.useRealTimers(); });
it('2982 purges at the start and then every hour, goes on after an error, and stops', async () => {
  vi.useFakeTimers();
  const errors: unknown[] = [], at: number[] = [];
  let time = 5;
  const stop = startPlaytestPurge({ purge: now => { at.push(now); return at.length === 1 ? Promise.reject(new Error('down')) : Promise.resolve(0); } }, () => time, e => { errors.push(e); });
  expect(at).toEqual([5]);
  time = 6; await vi.advanceTimersByTimeAsync(PLAYTEST_PURGE_INTERVAL_MS);
  expect(at).toEqual([5, 6]); expect(errors).toHaveLength(1);
  stop(); await vi.advanceTimersByTimeAsync(3 * PLAYTEST_PURGE_INTERVAL_MS);
  expect(at).toEqual([5, 6]);
});
