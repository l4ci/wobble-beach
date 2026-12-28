import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService } from '../../../src/app/online-service';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';
import { fakeSignaling } from '../net/fake-webrtc';
import { handChannel } from '../net/fake-channel';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { HandshakeError } from '../../../src/net/handshake';
import { isConnectFailureReport } from '../../../packages/shared';
import type { ConnectDiagnostics } from '../../../src/net/connect-diagnostics';

const diagnostics = { servers: { stun: 1, turn: 1, source: 'signal' as const }, ice: [{ state: 'checking', atMs: 2 }, { state: 'failed', atMs: 10 }],
  gathering: [{ state: 'complete', atMs: 3 }], local: ['mdns', 'srflx', 'mdns'] as const, remote: ['host'] as const };
function setup(build = '012345abcdef') {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const attempts: { opts: ConnectOptions; resolve: (l: PeerLink) => void; reject: (e: unknown) => void }[] = [];
  const svc = createOnlineService({ app, signalUrl: 'wss://beach.test/api/signal',
    build: () => build, now: () => Date.now(), rng: seededRng(2),
    openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
    net: { connectSignaling: fakeSignaling, connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }) },
  });
  return { app, svc, attempts, reject: (e: unknown) => attempts.at(-1)!.reject(e) };
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Firefox/130.0 identifying-device-details' }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const flush = () => vi.advanceTimersByTimeAsync(0);
/** This is the production validator used by the HTTP endpoint, applied to actual public-workflow output. */
function emittedReport(index = 0) {
  const body: unknown = JSON.parse(vi.mocked(fetch).mock.calls[index][1]!.body as string);
  expect(isConnectFailureReport(body)).toBe(true);
  if (!isConnectFailureReport(body)) throw new Error('Client emitted an invalid report');
  return body;
}

describe('anonymous failure reporting', () => {
  it.each(['timeout', 'ice-failed', 'not-found', 'full', 'signaling-closed', 'peer-left', 'queue-full', 'room-expired'] as const)(
    'emits an accepted transport %s report without optional diagnostics', async reason => {
      const t = setup(); t.svc.join('ABCD'); t.reject(new ConnectError(reason)); await flush();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(emittedReport().reason).toBe(reason);
      expect(emittedReport()).not.toHaveProperty('iceServers');
      t.svc.leave();
    });

  it.each([new Error('192.0.2.1 credential=secret'),
    Object.assign(new ConnectError('timeout'), { reason: '192.0.2.1 credential=secret' })])(
    'bounds unclassified transport errors at runtime (%s)', async error => {
      const t = setup(); t.svc.join('ABCD'); t.reject(error); await flush();
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(emittedReport().reason).toBe('transport-error');
      expect(vi.mocked(fetch).mock.calls[0][1]!.body).not.toContain('192.0.2.1');
      t.svc.leave();
    });

  it('emits the maximal ICE summary and clamps elapsed time through the shared seam', async () => {
    const d: ConnectDiagnostics = { servers: { stun: 1000, turn: 0, source: 'fallback' },
      ice: ['new', 'checking', 'connected', 'completed', 'disconnected', 'failed', 'closed'].map(state => ({ state, atMs: 0 })),
      gathering: ['new', 'gathering', 'complete'].map(state => ({ state, atMs: 0 })),
      local: [...Array(100).fill('relay'), 'host', 'srflx', 'prflx', 'mdns', 'unknown'],
      remote: [...Array(100).fill('relay'), 'host', 'srflx', 'prflx', 'mdns', 'unknown'] };
    const t = setup(); t.svc.join('ABCD'); vi.setSystemTime(Date.now() + 100_000_000);
    t.reject(new ConnectError('ice-failed', d)); await flush();
    const report = emittedReport();
    expect(report.elapsedMs).toBe(86_400_000);
    expect(report.iceServers).toBe('stun x99, turn unavailable (fallback); relay local 99, remote 99');
    expect(report.iceServers).toHaveLength(64);
    expect(new TextEncoder().encode(vi.mocked(fetch).mock.calls[0][1]!.body as string).length).toBeLessThanOrEqual(1024);
    t.svc.leave();
  });

  it.each(['closed', 'timeout'] as const)('emits an accepted handshake %s report', async reason => {
    const t = setup(); t.svc.quick(); t.attempts[0].opts.quick!.onSeat('host', 'ABCD');
    let drop = () => {};
    t.attempts[0].resolve({ channel: handChannel(), pairType: async () => 'host', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null,
      onClose: cb => { drop = cb; return () => {}; }, close() {} });
    await flush();
    if (reason === 'closed') drop(); else await vi.advanceTimersByTimeAsync(15_000);
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport().reason).toBe(`handshake-${reason}`);
    t.svc.leave();
  });

  it('projects hostile runtime diagnostics without addresses, credentials or identifiers', async () => {
    const secret = '192.0.2.1 credential=secret room=ABCD profile=device-id';
    const hostile = { servers: { stun: Number.NaN, turn: -5, source: secret },
      ice: [{ state: secret, atMs: 0 }, { state: 'failed', atMs: 1 }], gathering: [{ state: secret, atMs: 0 }],
      local: [secret, 'relay', 'relay'], remote: [secret, 'host'], credential: secret } as unknown as ConnectDiagnostics;
    const t = setup(); t.svc.join('ABCD'); t.reject(new ConnectError('ice-failed', hostile)); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = vi.mocked(fetch).mock.calls[0][1]!.body as string;
    expect(body).not.toContain(secret);
    expect(emittedReport()).toMatchObject({ ice: ['failed'], gathering: [], local: ['relay'], remote: ['host'],
      iceServers: 'stun x0, turn unavailable (fallback); relay local 2, remote 0' });
    t.svc.leave();
  });

  it('sends one bounded credential-free report with coarse diagnostics and preserves the failure UI', async () => {
    const t = setup(); t.svc.join('ABCD'); await vi.advanceTimersByTimeAsync(15_000);
    t.reject(new ConnectError('ice-failed', { ...diagnostics, local: [...diagnostics.local], remote: [...diagnostics.remote] }));
    await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = vi.mocked(fetch).mock.calls[0];
    expect(url).toBe('https://beach.test/api/connect-failures');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' } });
    expect(emittedReport()).toMatchObject({ role: 'guest', build: '012345abcdef', browser: 'firefox', elapsedMs: 15000,
      ice: ['checking', 'failed'], gathering: ['complete'], local: ['mdns', 'srflx'], remote: ['host'], iceServers: 'stun x1, turn x1 (signal); relay local 0, remote 0' });
    expect(new TextEncoder().encode(init!.body as string).length).toBeLessThanOrEqual(1024);
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
    t.svc.leave(); await flush(); expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([400, 404, 429, 204, 500])('an API answering HTTP %i is a harmless no-op (a pre-TURN API rejects the iceServers field with 400 invalid-report)', async status => {
    const body = vi.fn(() => { throw new Error('body must not be read'); });
    vi.mocked(fetch).mockResolvedValue({ ok: status < 300, status, json: body, text: body } as unknown as Response);
    const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    try {
      const t = setup(); t.svc.join('ABCD');
      t.reject(new ConnectError('ice-failed', { ...diagnostics, local: [...diagnostics.local], remote: [...diagnostics.remote] })); await flush();
      expect(emittedReport()).toHaveProperty('iceServers');
      await vi.advanceTimersByTimeAsync(5000);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(body).not.toHaveBeenCalled();
      for (const log of logs) expect(log).not.toHaveBeenCalled();
      expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
      t.svc.leave(); t.svc.join('EFGH');
      expect(t.attempts).toHaveLength(2);
      expect(t.app.session.online.conn.phase).not.toBe('failed');
      t.svc.leave();
    } finally { logs.forEach(log => log.mockRestore()); }
  });

  it.each(['reject', 'throw', 'pending'] as const)('a %s in reporting cannot delay or replace the player failure', async mode => {
    vi.mocked(fetch).mockImplementation(() => {
      if (mode === 'throw') throw new Error('blocked');
      return mode === 'reject' ? Promise.reject(new Error('offline')) : new Promise(() => {});
    });
    const t = setup(); t.svc.join('ABCD'); t.reject(new ConnectError('timeout')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: 'no-direct' });
    if (mode === 'pending') {
      const signal = vi.mocked(fetch).mock.calls[0][1]!.signal!;
      expect(signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(5000);
      expect(signal.aborted).toBe(true);
      expect(t.app.session.online.conn.error).toBe('no-direct');
    }
    t.svc.leave();
  });

  it('ignores a replaced/cancelled attempt instead of reporting it as a connect failure', async () => {
    const t = setup(); t.svc.join('ABCD'); t.svc.leave(); t.reject(new ConnectError('signaling-closed')); await flush();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reports only the current attempt when a replaced connection rejects late', async () => {
    const t = setup(); t.svc.join('ABCD'); t.svc.join('EFGH');
    t.attempts[0].reject(new ConnectError('ice-failed')); await flush();
    expect(fetch).not.toHaveBeenCalled();
    t.reject(new ConnectError('timeout')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport().reason).toBe('timeout');
    t.svc.leave();
  });

  it('reports each failed quick pairing once and excludes an empty queue', async () => {
    const t = setup(); t.svc.quick();
    t.attempts[0].opts.quick!.onSeat('host', 'ABCD');
    t.reject(new ConnectError('ice-failed')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport().role).toBe('quick');
    expect(t.attempts).toHaveLength(2);
    t.reject(new ConnectError('signaling-closed')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    t.svc.leave();
  });

  it('uses the host role for a failed friend-host attempt', async () => {
    const t = setup(); t.svc.host({ mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } });
    t.reject(new ConnectError('timeout')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport().role).toBe('host');
    t.svc.leave();
  });

  it.each(['version', 'invalid'] as const)('reports handshake %s rejection once even when resource teardown closes the channel', async reason => {
    const t = setup(); t.svc.join('ABCD');
    const channel = handChannel();
    let closeListener = () => {};
    t.attempts[0].resolve({ channel, pairType: async () => 'host', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: cb => { closeListener = cb; return () => {}; }, close: () => closeListener() });
    await flush(); channel.deliver({ t: 'reject', reason }); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport()).toMatchObject({ reason: `handshake-${reason}`, ice: [], gathering: [], local: [], remote: [] });
    expect(t.app.session.online.conn).toMatchObject({ phase: 'failed', error: reason === 'version' ? 'version' : 'other' });
    t.svc.leave();
  });

  it('excludes successful matches and failed reconnects during a match', async () => {
    const t = setup(); t.svc.join('ABCD');
    const channel = handChannel(); let drop = () => {};
    t.attempts[0].resolve({ channel, pairType: async () => 'host', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: cb => { drop = cb; return () => {}; }, close() {} });
    await flush();
    channel.deliver({ t: 'hello', build: '012345abcdef', seed: 5, daytime: 'noon', seasons: [], 
      rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
      cosmetics: { name: 'Private name', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
    await flush(); channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); await flush();
    expect(t.app.session.online.phase).toBe('playing'); expect(fetch).not.toHaveBeenCalled();
    drop(); t.reject(new ConnectError('ice-failed')); await flush();
    expect(t.app.session.online.phase).toBe('reconnecting'); expect(fetch).not.toHaveBeenCalled();
    t.svc.leave();
  });

  it.each([
    ['Mozilla Chrome/130 Safari/537 Edg/130', 'chromium'], ['Mozilla CriOS/130 Mobile Safari/604', 'chromium'],
    ['Mozilla FxiOS/130 Mobile Safari/604', 'firefox'], ['Mozilla Version/18 Mobile Safari/604', 'safari'], ['identifying unknown agent', 'other'],
  ])('reduces %s to %s and replaces an unsupported build with unknown', async (userAgent, browser) => {
    vi.stubGlobal('navigator', { userAgent });
    const t = setup('private-device-id'); t.svc.join('ABCD'); t.reject(new ConnectError('timeout')); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport()).toMatchObject({ browser, build: 'unknown' });
    t.svc.leave();
  });

  it('never sends arbitrary error reasons supplied by a peer', async () => {
    const t = setup(); t.svc.join('ABCD');
    t.reject(Object.assign(new HandshakeError('invalid'), { reason: '192.0.2.1 private-room-and-device' })); await flush();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(emittedReport().reason).toBe('handshake-error');
    expect(vi.mocked(fetch).mock.calls[0][1]!.body).not.toContain('192.0.2.1');
    t.svc.leave();
  });
});
