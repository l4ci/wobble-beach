import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { deletionRecovery } from '../src/deletion-recovery';

beforeEach(() => { vi.useFakeTimers(); vi.spyOn(console, 'error').mockImplementation(() => undefined); vi.spyOn(console, 'log').mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

it('3154 a second interrupted deletion during a cleanup needs a cleanup of its own before the lock opens', async () => {
  const done: (() => void)[] = [];
  const recovery = deletionRecovery(() => new Promise<void>(resolve => { done.push(resolve); }), [10, 20]);
  recovery.interrupted(new Error('first'));
  await vi.advanceTimersByTimeAsync(10);
  recovery.interrupted(new Error('second'));
  done[0]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(recovery.locked()).toBe(true);
  await vi.advanceTimersByTimeAsync(10);
  done[1]!();
  await vi.advanceTimersByTimeAsync(0);
  expect(recovery.locked()).toBe(false);
  expect(done).toHaveLength(2);
});

it('3154 a stop ends the attempts and keeps the lock', async () => {
  const reconcile = vi.fn(() => Promise.reject(new Error('down')));
  const recovery = deletionRecovery(reconcile, [10, 20, 30]);
  recovery.interrupted(new Error('fault'));
  await vi.advanceTimersByTimeAsync(10);
  recovery.stop();
  await vi.advanceTimersByTimeAsync(1000);
  expect(reconcile).toHaveBeenCalledTimes(1);
  expect(recovery.locked()).toBe(true);
});
