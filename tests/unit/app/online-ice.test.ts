import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService } from '../../../src/app/online-service';
import { createAppState } from '../../../src/game/state';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { t as text } from '../../../src/i18n';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import { fakeSignaling } from '../net/fake-webrtc';

/** What the server names on the first socket; a later attempt starts with it (#2935). */
const stun = [{ urls: ['stun:beach.test:3478'] }];
const turn = [{ urls: ['turn:relay.example:3478?transport=udp'], username: '3600:random', credential: 'derived' }];
function setup({ waitCertificate = false, allowTurn = true, skinParts = undefined as (() => Promise<void> | null) | undefined, notify = (_text: string) => {} } = {}) {
  let resolve!: (certificate: RTCCertificate | null) => void;
  const certificate = vi.fn(() => new Promise<RTCCertificate | null>(r => { resolve = r; }));
  const connectPeer = vi.fn((_opts: ConnectOptions) => new Promise<PeerLink>(() => {}));
  const connectSignaling = vi.fn(fakeSignaling);
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const svc = createOnlineService({ app, signalUrl: 'wss://example.test/api/signal', allowTurn,
    build: () => 'test', now: Date.now, rng: seededRng(2),
    openMatch() {}, changed() {}, startBot() {}, notify, download() {},
    ...(skinParts ? { skinParts } : {}),
    net: { connectSignaling, connectPeer, ...(waitCertificate ? { certificate } : {}) } });
  return { svc, app, certificate, connectPeer, connectSignaling, resolve: (cert: RTCCertificate | null = null) => resolve(cert) };
}
function start(t: ReturnType<typeof setup>, role: 'host' | 'guest' | 'quick') {
  if (role === 'host') t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: CUSTOM_DEFAULT });
  else if (role === 'guest') t.svc.join('ABCD'); else t.svc.quick();
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true })); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('signaling ICE configuration', () => {
  it.each(['host', 'guest', 'quick'] as const)('%s passes the live attempt to the transport without a fetch and names no server of its own', role => {
    const t = setup(); start(t, role);
    expect(t.connectPeer).toHaveBeenCalledTimes(1);
    const opts = t.connectPeer.mock.calls[0][0];
    expect(opts).toMatchObject({ role, iceServers: [], iceServerSource: 'fallback', turn: {}, allowTurn: true });
    expect(opts.isCurrent?.()).toBe(true);
    expect(globalThis.fetch).not.toHaveBeenCalled();
    t.svc.leave();
    expect(opts.isCurrent?.()).toBe(false);
  });

  it.each(['host', 'guest', 'quick'] as const)('%s awaits the certificate before opening signaling or starting the connection timer', async role => {
    const t = setup({ waitCertificate: true }); start(t, role);
    expect(t.certificate).toHaveBeenCalledTimes(1);
    expect(t.connectPeer).not.toHaveBeenCalled();
    expect(t.connectSignaling).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1900);
    const cert = {} as RTCCertificate;
    t.resolve(cert); await vi.advanceTimersByTimeAsync(0);
    expect(t.connectPeer).toHaveBeenCalledTimes(1);
    expect(t.connectPeer.mock.calls[0][0]).toMatchObject({ role, iceServers: [], iceServerSource: 'fallback', certificate: cert,
      timeoutMs: role === 'host' ? 300000 : 15000 });
    expect(globalThis.fetch).not.toHaveBeenCalled();
    t.svc.leave();
  });

  it.each(['host', 'guest', 'quick'] as const)('%s loads the skin parts an opponent may wear before it connects (#2091)', async role => {
    let loaded!: () => void;
    const t = setup({ skinParts: () => new Promise<void>(r => { loaded = r; }) }); start(t, role);
    expect(t.connectPeer).not.toHaveBeenCalled();
    loaded(); await vi.advanceTimersByTimeAsync(0);
    expect(t.connectPeer).toHaveBeenCalledTimes(1);
    t.svc.leave();
  });

  it('does not start a cancelled attempt when its certificate arrives late', async () => {
    const t = setup({ waitCertificate: true }); t.svc.join('ABCD'); t.svc.leave();
    t.resolve(); await vi.advanceTimersByTimeAsync(0);
    expect(t.connectPeer).not.toHaveBeenCalled();
    expect(t.connectSignaling).not.toHaveBeenCalled();
    expect(t.app.session.online.conn.phase).toBe('idle');
  });

  it('retains the same TURN cache over quick retries, replacement sockets and new searches', async () => {
    // A transport rejection starts the next pairing try on a fresh signaling socket.
    const u = setup();
    u.connectPeer.mockImplementationOnce(() => Promise.reject(new ConnectError('ice-failed')));
    u.svc.quick();
    const retryFirst = u.connectPeer.mock.calls[0][0];
    expect(retryFirst.turn).toBeDefined();
    retryFirst.turn!.ice = turn;
    u.connectSignaling.mock.results[0]!.value.emit({ t: 'stun', urls: stun[0]!.urls });
    await vi.advanceTimersByTimeAsync(0);
    expect(u.connectPeer).toHaveBeenCalledTimes(2);
    const retry = u.connectPeer.mock.calls[1][0];
    expect(retry.turn).toBe(retryFirst.turn);
    expect(retry.turn!.ice).toBe(turn);
    expect(retry.iceServers).toEqual(stun);
    expect(retry.isCurrent?.()).toBe(true);
    expect(retryFirst.isCurrent?.()).toBe(false);
    expect(u.connectSignaling).toHaveBeenCalledTimes(2);
    u.svc.leave(); u.svc.quick();
    expect(u.connectPeer.mock.calls[2][0].turn).toBe(retryFirst.turn);
    expect(u.connectPeer.mock.calls[2][0].iceServers).toEqual(stun);
    u.svc.leave();
  });

  it.each([['address', 'online.turn.limited'], ['global', 'online.turn.unavailable']] as const)('a relay refusal for the %s limit shows its own message', (reason, key) => {
    const notify = vi.fn();
    const t = setup({ notify }); start(t, 'guest');
    t.connectPeer.mock.calls[0][0].onTurnUnavailable?.(reason);
    expect(notify.mock.calls).toEqual([[text(key)]]);
    expect(t.app.session.online.conn.turnUnavailable).toBe(reason);
    t.svc.leave();
  });

  it.each(['host', 'guest', 'quick'] as const)('%s preserves the debug STUN-only setting', role => {
    const t = setup({ allowTurn: false }); start(t, role);
    expect(t.connectPeer.mock.calls[0][0].allowTurn).toBe(false);
    t.svc.leave();
  });
});
