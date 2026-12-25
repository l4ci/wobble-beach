import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGameViewLoader, type GameView } from '../../../src/app/game-view-load';
import * as real from '../../../src/app/game-view';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { installOnlineKit, onlineMatch } from '../../../src/game/online-match';

afterEach(() => { installOnlineKit(real.onlineKit); });

describe('game-view loader (#2088)', () => {
  it('imports once, answers current() from then on and installs the online kit', async () => {
    installOnlineKit(null);
    const module = vi.fn(() => Promise.resolve(real as GameView));
    const loader = createGameViewLoader(module);
    expect(loader.current()).toBeNull();
    void loader.warm();
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect(a).toBe(real); expect(b).toBe(real);
    expect(module).toHaveBeenCalledTimes(1);
    expect(loader.current()).toBe(real);
  });
  it('a failed import is tried again by the next load; warm swallows the failure', async () => {
    const module = vi.fn<() => Promise<GameView>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(real as GameView);
    const loader = createGameViewLoader(module);
    void loader.warm();
    await expect(loader.load()).rejects.toThrow('offline');
    expect(loader.current()).toBeNull();
    await expect(loader.load()).resolves.toBe(real);
    expect(module).toHaveBeenCalledTimes(2);
  });
  it('without the kit an online start throws before it changes the session', () => {
    installOnlineKit(null);
    const app = createAppState({ createFxState, rng: seededRng(1) });
    const before = JSON.stringify({ mode: app.session.mode, phase: app.session.online.phase });
    expect(() => onlineMatch(app).start({} as never)).toThrow(/game view/);
    expect(JSON.stringify({ mode: app.session.mode, phase: app.session.online.phase })).toBe(before);
  });
});
