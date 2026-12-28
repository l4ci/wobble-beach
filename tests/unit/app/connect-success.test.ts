import { createFxState } from '../../../src/fx/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnlineService } from '../../../src/app/online-service';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { ConnectError, type ConnectOptions, type PairType, type PeerLink } from '../../../src/net/webrtc';
import { fakeSignaling } from '../net/fake-webrtc';
import { handChannel } from '../net/fake-channel';
import { CUSTOM_DEFAULT } from '../../../src/config/rules';
import { isConnectSuccessReport } from '../../../packages/shared';

function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  const attempts: { opts: ConnectOptions; resolve: (l: PeerLink) => void; reject: (e: unknown) => void }[] = [];
  const svc = createOnlineService({ app, signalUrl: 'wss://beach.test/api/signal',
    build: () => '012345abcdef', now: () => Date.now(), rng: seededRng(2),
    openMatch() {}, changed() {}, download() {}, startBot() {}, notify() {},
    net: { connectSignaling: fakeSignaling, connectPeer: opts => new Promise<PeerLink>((resolve, reject) => { attempts.push({ opts, resolve, reject }); }) },
  });
  return { app, svc, attempts };
}
beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Firefox/130.0 identifying-device-details' }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const flush = () => vi.advanceTimersByTimeAsync(0);
const deliverHello = (channel: ReturnType<typeof handChannel>) => channel.deliver({ t: 'hello', build: '012345abcdef', seed: 5, daytime: 'noon', seasons: [],
  rules: { mode: 'online', turbo: false, setsMode: 1, custom: { ...CUSTOM_DEFAULT } },
  cosmetics: { name: 'Private name', color: 'Blau', skin: { id: 'bumps', parts: [] }, ball: 'ball:logo', country: 'XX', level: null } });
/**
 * The guest joins room ABCD. The negotiation starts `waitMs` after the call (the connect tells it through `onNegotiating`) and
 * the link opens `afterMs` later; the handshake runs and the match starts. The report must show `afterMs`, never `waitMs`.
 */
async function connect(t: ReturnType<typeof setup>, pairType: () => Promise<PairType>, afterMs = 2500, waitMs = 0) {
  t.svc.join('ABCD'); await vi.advanceTimersByTimeAsync(waitMs);
  t.attempts[0].opts.onNegotiating?.(); await vi.advanceTimersByTimeAsync(afterMs);
  const channel = handChannel();
  t.attempts[0].resolve({ channel, pairType, onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: () => () => {}, close() {} });
  await flush(); deliverHello(channel); await flush(); channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); await flush();
}
const sent = () => vi.mocked(fetch).mock.calls.filter(c => String(c[0]).endsWith('/connect-successes'));

describe('2581 anonymous success report', () => {
  it.each(['host', 'srflx', 'prflx', 'relay'] as const)('sends one report with the path %s and the time to link, once the match runs', async path => {
    const t = setup(); await connect(t, async () => path);
    expect(t.app.session.online.phase).toBe('playing');
    expect(sent()).toHaveLength(1);
    const [url, init] = sent()[0];
    expect(url).toBe('https://beach.test/api/connect-successes');
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', headers: { 'Content-Type': 'application/json' } });
    expect(JSON.parse(init!.body as string)).toEqual({ path, elapsedMs: 2500 });
    t.svc.leave(); await flush();
    expect(sent()).toHaveLength(1); // leaving, or the time passing, sends no second report
    await vi.advanceTimersByTimeAsync(60_000); expect(sent()).toHaveLength(1);
  });
  it('carries nothing but the path and the time: no room, build, browser, address or identifier', async () => {
    const t = setup(); await connect(t, async () => 'srflx');
    const body = sent()[0][1]!.body as string;
    expect(Object.keys(JSON.parse(body))).toEqual(['path', 'elapsedMs']);
    expect(isConnectSuccessReport(JSON.parse(body))).toBe(true);
    expect(body).not.toMatch(/ABCD|012345abcdef|Firefox|identifying|Private name|guest|host/);
    expect(new TextEncoder().encode(body).length).toBeLessThanOrEqual(64);
    t.svc.leave();
  });
  it.each(['unknown', 'mdns', '192.0.2.1 secret'] as const)('sends nothing when the path is %s', async path => {
    const t = setup(); await connect(t, async () => path as PairType);
    expect(t.app.session.online.phase).toBe('playing');
    expect(sent()).toHaveLength(0);
    t.svc.leave();
  });
  it('sends no success report for a failed attempt', async () => {
    const t = setup(); t.svc.join('ABCD'); t.attempts[0].reject(new ConnectError('timeout')); await flush();
    expect(sent()).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls.map(c => String(c[0]))).toEqual(['https://beach.test/api/connect-failures']);
    t.svc.leave();
  });
  it.each(['reject', 'throw', 'pending'] as const)('a %s in the report cannot touch the match start', async mode => {
    vi.mocked(fetch).mockImplementation(() => {
      if (mode === 'throw') throw new Error('blocked');
      return mode === 'reject' ? Promise.reject(new Error('offline')) : new Promise(() => {});
    });
    const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    try {
      const t = setup(); await connect(t, async () => 'relay');
      expect(sent()).toHaveLength(1);
      expect(t.app.session.online.phase).toBe('playing');
      if (mode === 'pending') {
        const signal = sent()[0][1]!.signal!;
        expect(signal.aborted).toBe(false);
        await vi.advanceTimersByTimeAsync(5000);
        expect(signal.aborted).toBe(true); // cut at 5 s, never retried
        expect(sent()).toHaveLength(1);
      }
      expect(t.app.session.online.phase).toBe('playing');
      for (const log of logs) expect(log).not.toHaveBeenCalled();
      t.svc.leave();
    } finally { logs.forEach(log => log.mockRestore()); }
  });
  it.each(['reject', 'pending'] as const)('a pair lookup that does %s cannot touch the match start', async mode => {
    const t = setup();
    await connect(t, () => mode === 'reject' ? Promise.reject(new Error('stats gone')) : new Promise<PairType>(() => {}));
    expect(t.app.session.online.phase).toBe('playing');
    expect(sent()).toHaveLength(0);
    t.svc.leave();
  });
  it('the report is never awaited: the match starts before the pair lookup answers', async () => {
    let answer: (p: PairType) => void = () => {};
    const t = setup(); await connect(t, () => new Promise<PairType>(r => { answer = r; }));
    expect(t.app.session.online.phase).toBe('playing');
    expect(sent()).toHaveLength(0);
    answer('host'); await flush();
    expect(sent()).toHaveLength(1);
    t.svc.leave();
  });
  it.each([400, 404, 429, 204, 500])('a server answering HTTP %i (an older API has no route: 404) is a harmless no-op', async status => {
    const body = vi.fn(() => { throw new Error('body must not be read'); });
    vi.mocked(fetch).mockResolvedValue({ ok: status < 300, status, json: body, text: body } as unknown as Response);
    const logs = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];
    try {
      const t = setup(); await connect(t, async () => 'host');
      await vi.advanceTimersByTimeAsync(5000);
      expect(sent()).toHaveLength(1);
      expect(body).not.toHaveBeenCalled();
      for (const log of logs) expect(log).not.toHaveBeenCalled();
      expect(t.app.session.online.phase).toBe('playing');
      t.svc.leave();
    } finally { logs.forEach(log => log.mockRestore()); }
  });
});

describe('2581 the time to link is the negotiation, not the waiting around it', () => {
  const rules = { mode: 'online' as const, turbo: false, setsMode: 1 as const, custom: { ...CUSTOM_DEFAULT } };
  const body = () => JSON.parse(sent()[0][1]!.body as string);
  /** The host side of a handshake as the guest answers it: welcome, five pongs. */
  async function handshake(channel: ReturnType<typeof handChannel>) {
    const hello = channel.sent[0] as { cosmetics: unknown };
    channel.deliver({ t: 'welcome', cosmetics: hello.cosmetics } as never);
    for (let n = 0; n < 5; n++) channel.deliver({ t: 'pong', n });
    await flush();
  }
  it('a guest: the call starts the clock only when the host answered, the link time is the negotiation', async () => {
    const t = setup(); await connect(t, async () => 'host', 700, 4000);
    expect(body()).toEqual({ path: 'host', elapsedMs: 700 });
    t.svc.leave();
  });
  it('a host who waited a minute for the guest reports the short negotiation, not the wait', async () => {
    const t = setup(); t.svc.host({ ...rules });
    await vi.advanceTimersByTimeAsync(60_000); // the room stands, nobody has come
    t.attempts[0].opts.onNegotiating?.();      // the guest arrives
    await vi.advanceTimersByTimeAsync(800);
    const channel = handChannel();
    t.attempts[0].resolve({ channel, pairType: async () => 'srflx', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: () => () => {}, close() {} });
    await flush(); await handshake(channel);
    t.svc.start(); await flush();
    expect(t.app.session.online.phase).toBe('playing');
    expect(body()).toEqual({ path: 'srflx', elapsedMs: 800 });
    t.svc.leave();
  });
  it('a quick host: the search, the pairing wait, the start countdown and the accept decision are not in the time', async () => {
    const t = setup(); t.svc.quick();
    await vi.advanceTimersByTimeAsync(20_000);
    t.attempts[0].opts.quick!.onSeat('host', 'ABCD'); t.attempts[0].opts.onNegotiating?.();
    await vi.advanceTimersByTimeAsync(1200);
    const channel = handChannel();
    t.attempts[0].resolve({ channel, pairType: async () => 'relay', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: () => () => {}, close() {} });
    await flush(); await handshake(channel);
    await vi.advanceTimersByTimeAsync(12_000);   // the countdown and the player's accept decision
    channel.deliver({ t: 'accept' }); await vi.advanceTimersByTimeAsync(5_000);
    expect(t.app.session.online.phase).toBe('playing');
    expect(body()).toEqual({ path: 'relay', elapsedMs: 1200 });
    t.svc.leave();
  });
  it('a failed negotiation start (no onNegotiating call) sends no report rather than an inflated one', async () => {
    const t = setup(); t.svc.join('ABCD'); await vi.advanceTimersByTimeAsync(3000);
    const channel = handChannel();
    t.attempts[0].resolve({ channel, pairType: async () => 'host', onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint: null, onClose: () => () => {}, close() {} });
    await flush(); deliverHello(channel); await flush(); channel.deliver({ t: 'start', maxPredictionTicks: 8, delay: 3 }); await flush();
    expect(t.app.session.online.phase).toBe('playing');
    expect(sent()).toHaveLength(0);
    t.svc.leave();
  });
});
