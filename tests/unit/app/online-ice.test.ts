import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService } from '../../../src/app/online-service';
import { createAppState } from '../../../src/game/state';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import { fakeSignaling } from '../net/fake-webrtc';

const turn = [{ urls: ['turn:relay.example:3478?transport=udp'], username: '7200:random', credential: 'derived' }];
function setup() {
  let resolve!: (servers: typeof turn) => void;
  const iceServers = vi.fn(() => new Promise<typeof turn>(r => { resolve = r; }));
  const connectPeer = vi.fn((_opts: ConnectOptions) => new Promise<PeerLink>(() => {}));
  const connectSignaling = vi.fn(fakeSignaling);
  const app = createAppState({ rng: seededRng(1), ballStyleCount: 14 });
  const svc = createOnlineService({ app, signalUrl: 'wss://example.test/api/signal', iceServers,
    build: () => 'test', now: Date.now, rng: seededRng(2), ballStyleCount: 14,
    openMatch() {}, changed() {}, startBot() {}, notify() {}, download() {}, net: { connectSignaling, connectPeer } });
  return { svc, app, iceServers, connectPeer, connectSignaling, resolve: () => resolve(turn) };
}
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('per-attempt ICE configuration', () => {
  it.each(['host', 'guest', 'quick'] as const)('%s awaits credentials before starting the connection timer', async role => {
    const t = setup();
    if (role === 'host') t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: CUSTOM_DEFAULT });
    else if (role === 'guest') t.svc.join('ABCD'); else t.svc.quick();
    expect(t.iceServers).toHaveBeenCalledTimes(1);
    expect(t.connectPeer).not.toHaveBeenCalled();
    expect(t.connectSignaling).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1900);
    t.resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(t.connectPeer).toHaveBeenCalledTimes(1);
    expect(t.connectPeer.mock.calls[0][0]).toMatchObject({ role, iceServers: turn, iceServerSource: 'api', timeoutMs: role === 'host' ? 600000 : 15000 });
    t.svc.leave();
  });

  it('does not start a cancelled attempt when its configuration arrives late', async () => {
    const t = setup(); t.svc.join('ABCD'); t.svc.leave();
    expect(t.iceServers).toHaveBeenCalledTimes(1);
    t.resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(t.connectPeer).not.toHaveBeenCalled();
    expect(t.connectSignaling).not.toHaveBeenCalled();
    expect(t.app.session.online.conn.phase).toBe('idle');
  });

  it('fetches fresh credentials for every quick retry', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    const t = setup(); t.svc.quick();
    expect(t.iceServers).toHaveBeenCalledTimes(1);
    t.resolve(); await vi.advanceTimersByTimeAsync(0);
    t.connectPeer.mockImplementationOnce(() => Promise.reject(new ConnectError('ice-failed')));
    t.svc.leave(); t.svc.quick(); t.resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(t.iceServers).toHaveBeenCalledTimes(3);
    t.svc.leave();
  });
});
