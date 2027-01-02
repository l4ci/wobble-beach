import { afterEach, describe, expect, it, vi } from 'vitest';
import { installOnlineCode, type OnlineCode } from '../../../src/app/game-view-load';
import { onlineKit } from '../../../src/app/online-match-code';
import { connection } from '../../../src/app/online-connection';
import { connectPeer, installConnection } from '../../../src/net/connection';
import { createAppState } from '../../../src/game/state';
import { createFxState } from '../../../src/fx/state';
import { seededRng } from '../../../src/sim/rng';
import { installOnlineKit, onlineMatch } from '../../../src/game/online-match';

const real: OnlineCode = { onlineKit, connection };
afterEach(() => { installOnlineCode(real); });

describe('the code of an online match (#2980)', () => {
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
