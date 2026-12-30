import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { FEEDBACK_LIMITS, FEEDBACK_PURGE_INTERVAL_MS, memoryFeedbackStore, startFeedbackPurge } from '../src/feedback-store';
import { feedbackStoreContract } from './feedback-store-contract';

feedbackStoreContract('memory', limits => Promise.resolve({
  store: memoryFeedbackStore(id => (id.startsWith('a') ? 'Ada' : null), { ...FEEDBACK_LIMITS, ...limits }), accounts: ['a0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002'],
}));

it('3096 purges at start and then every hour with the server clock, also after a failed run, until it stops', async () => {
  vi.useFakeTimers();
  try {
    let clock = 1000;
    const calls: number[] = [], errors: unknown[] = [], fail = new Error('db down');
    const stop = startFeedbackPurge({ purge: now => { calls.push(now); return calls.length === 2 ? Promise.reject(fail) : Promise.resolve(0); } }, () => clock, e => errors.push(e));
    clock = 2000; await vi.advanceTimersByTimeAsync(FEEDBACK_PURGE_INTERVAL_MS);
    clock = 3000; await vi.advanceTimersByTimeAsync(FEEDBACK_PURGE_INTERVAL_MS);
    stop(); await vi.advanceTimersByTimeAsync(2 * FEEDBACK_PURGE_INTERVAL_MS);
    expect([calls, errors]).toEqual([[1000, 2000, 3000], [fail]]);
  } finally { vi.useRealTimers(); }
});
it('3096 the server starts the purge and stops it on close', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  expect(main).toMatch(/const stopFeedbackPurge\s*=\s*startFeedbackPurge\(store\.feedback\)/);
  expect(main).toMatch(/onClose'[^\n]*stopFeedbackPurge\(\)/);
});
