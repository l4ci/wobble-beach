import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENA_BOOT_WAIT_MS, arenaArtWithin, homeArenaHeld, loadArenaArt, menuSceneChanged, settleHomeArena } from '../../../src/app/arena-load';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); settleHomeArena(true); });

describe('waiting for the arena art at boot', () => {
  it('is true when the art arrives before the timer', async () => {
    const result = arenaArtWithin(ARENA_BOOT_WAIT_MS, () => new Promise<void>(r => setTimeout(r, 300)));
    await vi.advanceTimersByTimeAsync(300);
    expect(await result).toBe(true);
  });
  it('is false when the chunk hangs, at the timer and not later', async () => {
    let settled = false;
    const result = arenaArtWithin(ARENA_BOOT_WAIT_MS, () => new Promise<void>(() => {})).then(v => { settled = true; return v; });
    await vi.advanceTimersByTimeAsync(ARENA_BOOT_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toBe(false);
  });
  it('is false when the fetch fails, without waiting for the timer', async () => {
    expect(await arenaArtWithin(ARENA_BOOT_WAIT_MS, () => Promise.reject(new Error('offline')))).toBe(false);
  });
  it('is false for art that comes in after the timer', async () => {
    const result = arenaArtWithin(1000, () => new Promise<void>(r => setTimeout(r, 4000)));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe(false);
  });
  it('keeps the wait short', () => { expect(ARENA_BOOT_WAIT_MS).toBeLessThanOrEqual(1500); });
  it('decides once per menu scene: art that came late waits for the next scene, and a scene opened without it stays plain', async () => {
    settleHomeArena(false);
    expect(homeArenaHeld()).toBe(true);
    menuSceneChanged();
    expect(homeArenaHeld()).toBe(true);   // still no art: this screen keeps the old scenery too
    await loadArenaArt();
    expect(homeArenaHeld()).toBe(true);   // the art lands while the player looks at the screen
    menuSceneChanged();
    expect(homeArenaHeld()).toBe(false);
  });
});
