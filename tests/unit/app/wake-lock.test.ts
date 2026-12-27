import { expect, it, vi } from 'vitest';
import { createWakeLock } from '../../../src/app/wake-lock';

const settle = () => new Promise(resolve => setTimeout(resolve));
function browser() {
  const page = { visibilityState: 'visible' as DocumentVisibilityState };
  const locks: { released: boolean; release(): Promise<void> }[] = [];
  const request = vi.fn(async () => { const lock = { released: false, release: async () => { lock.released = true; } }; locks.push(lock); return lock as unknown as WakeLockSentinel; });
  return { page, locks, request };
}

it('holds one lock while it is wanted and lets go afterwards', async () => {
  const b = browser(), awake = createWakeLock(b.page, b);
  awake.want(true); awake.want(true); await settle(); awake.want(true); await settle();
  expect(b.request).toHaveBeenCalledTimes(1);
  awake.want(false); expect(b.locks[0]!.released).toBe(true);
});
it('asks again after the browser took the lock from a hidden page, and never while it is hidden', async () => {
  const b = browser(), awake = createWakeLock(b.page, b);
  awake.want(true); await settle();
  b.locks[0]!.released = true; b.page.visibilityState = 'hidden'; awake.want(true); await settle();
  expect(b.request).toHaveBeenCalledTimes(1);
  b.page.visibilityState = 'visible'; awake.want(true); await settle();
  expect(b.request).toHaveBeenCalledTimes(2);
});
it('gives a lock back that came after it was no longer wanted; a missing or refusing API changes nothing', async () => {
  const b = browser(), awake = createWakeLock(b.page, b);
  awake.want(true); awake.want(false); await settle();
  expect(b.locks[0]!.released).toBe(true);
  createWakeLock(b.page, undefined).want(true);
  createWakeLock(b.page, { request: async () => { throw new Error('low battery'); } }).want(true); await settle();
});
