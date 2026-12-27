import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCodeLoader, installOnlineCode, type OnlineCode } from '../../../src/app/game-view-load';
import { onlineKit } from '../../../src/app/online-match-code';
import { connection } from '../../../src/app/online-connection';
import { connectPeer, installConnection } from '../../../src/net/connection';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { installOnlineKit, onlineMatch } from '../../../src/game/online-match';

const real: OnlineCode = { onlineKit, connection };
afterEach(() => { installOnlineCode(real); });

describe('loader of the match code (#2088, #2980)', () => {
  it('imports once, answers current() from then on and installs the code first', async () => {
    const module = vi.fn(() => Promise.resolve(real)), arrived = vi.fn(() => { expect(loader.current()).toBeNull(); });
    const loader = createCodeLoader(module, arrived);
    expect(loader.current()).toBeNull();
    void loader.warm();
    const [a, b] = await Promise.all([loader.load(), loader.load()]);
    expect(a).toBe(real); expect(b).toBe(real);
    expect(module).toHaveBeenCalledTimes(1);
    expect(arrived).toHaveBeenCalledExactlyOnceWith(real);
    expect(loader.current()).toBe(real);
  });
  it('a failed import is tried again by the next load; warm swallows the failure', async () => {
    const module = vi.fn<() => Promise<OnlineCode>>().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(real);
    const loader = createCodeLoader(module);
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
  it('without the connection code a connection fails with a clear error, and works once it is installed', () => {
    installConnection(null);
    expect(() => connectPeer({} as never)).toThrow(/connection code/);
    const opened = vi.fn(() => Promise.reject(new Error('closed')));
    installConnection({ ...connection, connectPeer: opened });
    void connectPeer({} as never).catch(() => undefined);
    expect(opened).toHaveBeenCalledOnce();
  });
});
