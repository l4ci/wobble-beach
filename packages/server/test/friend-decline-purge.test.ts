import { describe, expect, it, vi } from 'vitest';
import { DECLINE_PURGE_INTERVAL_MS, startDeclinePurge } from '../src/friend-decline-purge';

// The timer half of #2485: what `purgeDeclined` deletes is the friends store contract (friends-contract.ts, both stores).
describe('2485 declined friend request purge', () => {
  it('runs at start and then every hour with the server clock, reports errors and stops', async () => {
    vi.useFakeTimers();
    try {
      let clock = 1_000;
      const calls: number[] = [];
      const errors: unknown[] = [];
      const fail = new Error('db down');
      const friends = { purgeDeclined: async (now: number) => { calls.push(now); if (calls.length === 2) throw fail; return 0; } };
      const stop = startDeclinePurge(friends, () => clock, e => errors.push(e));
      expect(calls).toEqual([1_000]);
      clock = 2_000;
      await vi.advanceTimersByTimeAsync(DECLINE_PURGE_INTERVAL_MS);
      expect(calls).toEqual([1_000, 2_000]);
      expect(errors).toEqual([fail]);
      // A failed run does not stop the next one.
      clock = 3_000;
      await vi.advanceTimersByTimeAsync(DECLINE_PURGE_INTERVAL_MS);
      expect(calls).toEqual([1_000, 2_000, 3_000]);
      stop();
      await vi.advanceTimersByTimeAsync(2 * DECLINE_PURGE_INTERVAL_MS);
      expect(calls).toHaveLength(3);
    } finally { vi.useRealTimers(); }
  });
});
