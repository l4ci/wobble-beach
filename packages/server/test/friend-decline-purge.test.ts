import { readFileSync } from 'node:fs';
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

  it('reports the number of deleted requests, and only when there was one', async () => {
    vi.useFakeTimers();
    try {
      const counts: number[] = [];
      const results = [0, 3];
      const stop = startDeclinePurge({ purgeDeclined: async () => results.shift() ?? 0 }, () => 0, () => {}, c => counts.push(c));
      await vi.advanceTimersByTimeAsync(DECLINE_PURGE_INTERVAL_MS);
      expect(counts).toEqual([0, 3]);
      stop();
      const lines: string[] = [];
      const log = vi.spyOn(console, 'log').mockImplementation((l: string) => { lines.push(l); });
      try {
        const stopDefault = startDeclinePurge({ purgeDeclined: async () => 2 });
        const stopQuiet = startDeclinePurge({ purgeDeclined: async () => 0 });
        await vi.advanceTimersByTimeAsync(0);
        stopDefault(); stopQuiet();
      } finally { log.mockRestore(); }
      expect(lines).toEqual(['declined friend requests purged: 2']);
    } finally { vi.useRealTimers(); }
  });

  // main.ts starts the server on import, so its wiring is checked in the source, as read-fence.test.ts does.
  it('is started by main.ts on the friends store and stopped when the server closes', () => {
    const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
    expect(main).toMatch(/const stopDeclinePurge\s*=\s*startDeclinePurge\(store\.friends\)/);
    expect(main).toMatch(/addHook\('onClose'[^\n]*stopDeclinePurge\(\)/);
  });
});
