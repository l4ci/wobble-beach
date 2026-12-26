import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPeer } from '../../../src/net/webrtc';
import { formatConnectIceSummary, isConnectFailureReport } from '../../../packages/shared/src/protocol/connect-failure';
import { parseServerMsg } from '../../../packages/shared/src/protocol/signal';
import { FakePeerConnection, fakeSignaling, type ConnectOverrides, type FakeSignaling } from './fake-webrtc';

const base = [{ urls: 'stun:example.test' }];
const ice = (seconds: number) => [{ urls: 'turn:localhost:20101', username: `${Math.floor(Date.now() / 1000) + seconds}:id`, credential: 'secret' }];
const reply = (sig: FakeSignaling, servers?: ReturnType<typeof ice>) => sig.emit({ t: 'turn', ice: servers, request: sig.sent.filter(m => m.t === 'turn').at(-1)?.request });
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(1_000_000); FakePeerConnection.all = []; vi.stubGlobal('RTCPeerConnection', FakePeerConnection); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const guest = { role: 'guest', code: 'ABCD' } as const;
/** Each role with the fields it needs, for the tests that run once per role. */
const seat = { host: { role: 'host' }, guest, quick: { role: 'quick', quick: { build: 'b', pairedTimeoutMs: 15000, onSeat() {} } } } as const;
function start(extra: ConnectOverrides = guest) {
  const sig = fakeSignaling();
  const result = connectPeer({ signaling: sig, iceServers: base, timeoutMs: 15000, keepSignaling: true, ...extra }).catch(e => e);
  return { sig, result };
}
describe('TURN from live membership', () => {
  it.each(['host', 'guest', 'quick'] as const)('%s requests a handshake credential only after pairing', role => {
    const onTurnUnavailable = vi.fn();
    const { sig } = start({ ...seat[role], turn: {}, onTurnUnavailable });
    expect(sig.sent.some(m => m.t === 'turn')).toBe(false);
    if (role === 'host') sig.emit({ t: 'peer-joined' }); else sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    expect(FakePeerConnection.all).toHaveLength(0);
    const request = sig.sent.find(m => m.t === 'turn');
    expect(request).toBeDefined();
    const requestIndex = sig.sent.findIndex(m => m.t === 'turn');
    // the server counts a relayed signal as handshake evidence, so the first one precedes the one request
    expect(sig.sent.slice(0, requestIndex).filter(m => m.t === 'signal')).toEqual([{ t: 'signal', data: { kind: 'ready', listener: 0 } }]);
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'pending' } } });
    sig.emit({ t: 'turn', request: request?.request, turnUnavailable: 'global' });
    expect(onTurnUnavailable.mock.calls).toEqual([['global']]);
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
    sig.emit({ t: 'turn', request: request?.request, turnUnavailable: 'global' });
    expect(onTurnUnavailable).toHaveBeenCalledTimes(1);
  });

  it.each(['host', 'guest', 'quick'] as const)('%s installs pairing credentials before constructing RTC', async role => {
    const { sig } = start(seat[role]);
    const turn = ice(3600);
    if (role === 'host') sig.emit({ t: 'peer-joined', ice: turn });
    else sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: turn });
    await flush();
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: [...base, ...turn] });
  });
  it('validates credentials and their bounds in server messages', () => {
    for (const t of ['joined', 'peer-joined', 'turn']) {
      const msg = { t, code: 'ABCD', role: 'guest', ice: ice(3600) };
      expect(parseServerMsg(JSON.stringify(msg))).toEqual(msg);
      expect(parseServerMsg(JSON.stringify({ ...msg, ice: [{ urls: 'turn:localhost' }] }))).toBeNull();
      expect(parseServerMsg(JSON.stringify({ ...msg, ice: Array(9).fill(ice(3600)[0]) }))).toBeNull();
    }
  });
  it('refreshes a live seat below half the five-minute TTL and buffers ready/ICE while waiting', async () => {
    const turn = { ice: ice(149) };
    const { sig } = start({ role: 'host', code: 'ABCD', rejoin: { reuse: true }, turn });
    expect(sig.sent.filter(m => m.t === 'turn')).toHaveLength(1);
    expect(sig.sent).toEqual([{ t: 'turn', turnUser: turn.ice[0].username, request: expect.any(Number) }]);
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 9 } });
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'buffered' } } });
    expect(FakePeerConnection.all).toHaveLength(0);
    const fresh = ice(3600);
    reply(sig, fresh);
    await flush();
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: [...base, ...fresh] });
    sig.emit({ t: 'signal', data: { kind: 'answer', sdp: 'answer' } }); await flush();
    expect(FakePeerConnection.all[0]?.added).toEqual([{ candidate: 'buffered' }]);
    expect(turn.ice).toEqual(fresh);
  });
  it('reuses a cached credential at half the five-minute TTL without waiting', () => {
    const turn = { ice: ice(150) };
    const { sig } = start({ ...guest, rejoin: { reuse: true }, turn });
    expect(sig.sent.filter(m => m.t === 'turn')).toHaveLength(0);
    expect(sig.sent[0]).toMatchObject({ t: 'signal', data: { kind: 'ready' } });
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: [...base, ...turn.ice] });
  });
  it('times out refresh at two seconds on STUN and ignores the late reply', async () => {
    const turn = { ice: ice(1) };
    const { sig } = start({ ...guest, rejoin: { reuse: true }, turn });
    await vi.advanceTimersByTimeAsync(1999);
    expect(FakePeerConnection.all).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
    reply(sig, ice(3600));
    expect(FakePeerConnection.all).toHaveLength(1);
    expect(turn.ice).toBeUndefined();
  });
  it('rejects a cancelled refresh as signaling-closed without changing credentials', async () => {
    let current = true;
    const turn = { ice: ice(1) }, old = turn.ice;
    const { sig, result } = start({ ...guest, timeoutMs: 1000, rejoin: { reuse: true }, turn, isCurrent: () => current });
    current = false;
    reply(sig, ice(3600));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await result).reason).toBe('signaling-closed');
    expect(FakePeerConnection.all).toHaveLength(0);
    expect(turn.ice).toBe(old);
  });
  it('sends the cached username when creating another code room and waits for pairing', () => {
    const turn = { ice: ice(3600) };
    const { sig } = start({ role: 'host', turn });
    expect(sig.sent).toEqual([{ t: 'create', turnUser: turn.ice[0].username }]);
    sig.emit({ t: 'room', code: 'ABCD' });
    expect(FakePeerConnection.all).toHaveLength(0);
    sig.emit({ t: 'peer-joined', ice: turn.ice });
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: [...base, ...turn.ice] });
  });
  it('ends a silent refresh at the shorter attempt deadline without opening RTC', async () => {
    const { sig, result } = start({ ...guest, timeoutMs: 1000, rejoin: { reuse: true }, turn: { ice: ice(1) } });
    let settled = false;
    void result.then(() => { settled = true; });
    expect(sig.sent.filter(m => m.t === 'turn')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(999);
    expect(settled).toBe(false);
    expect(FakePeerConnection.all).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect((await result).reason).toBe('timeout');
    expect(FakePeerConnection.all).toHaveLength(0);
  });
  it('sends a reuse hint on new sockets and quick retries, but waits for pairing authority', () => {
    const turn = { ice: ice(3600) };
    const { sig } = start({ ...guest, rejoin: { reuse: false, seat: 'seat' }, turn });
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'seat', turnUser: turn.ice[0].username }]);
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    expect(FakePeerConnection.all).toHaveLength(0);
    reply(sig);
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
    const quick = start({ role: 'quick', turn: { ice: ice(3600) }, quick: { build: 'b', pairedTimeoutMs: 15000, onSeat() {} } });
    expect(quick.sig.sent[0]).toMatchObject({ t: 'quick', turnUser: ice(3600)[0].username });
  });
});

describe('TURN fallback and late work', () => {
  it('uses the same visible STUN fallback for the shared-address issuance quota', () => {
    const turn = { ice: ice(1) }, onTurnUnavailable = vi.fn();
    const { sig } = start({ ...guest, turn, onTurnUnavailable, rejoin: { reuse: true } });
    const request = sig.sent.find(m => m.t === 'turn');
    sig.emit({ t: 'turn', request: request?.request, turnUnavailable: 'address' });
    expect(onTurnUnavailable.mock.calls).toEqual([['address']]);
    expect(turn.ice).toBeUndefined();
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
  });
  it('reports a real TURN 486 quota rejection once and clears cached credentials while STUN remains eligible', () => {
    const turn = { ice: ice(300) }, onTurnUnavailable = vi.fn();
    const { sig } = start({ ...guest, turn, onTurnUnavailable });
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: turn.ice });
    const pc = FakePeerConnection.all[0]!;
    expect(pc.config).toMatchObject({ iceServers: expect.arrayContaining([base[0]]) });
    pc.dispatchEvent(Object.assign(new Event('icecandidateerror'), { errorCode: 486 }));
    expect(onTurnUnavailable.mock.calls).toEqual([['address']]);   // the two allocations of this address, not a full relay
    expect(turn.ice).toBeUndefined();
    expect(pc.closed).toBe(false);
    pc.dispatchEvent(Object.assign(new Event('icecandidateerror'), { errorCode: 486 }));
    expect(onTurnUnavailable).toHaveBeenCalledTimes(1);
  });
  it('does not use signaling TURN in the explicit STUN-only debug mode', async () => {
    const turn = { ice: ice(3600) };
    const { sig } = start({ ...guest, turn, allowTurn: false });
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: ice(3600) });
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
    await flush();
  });
  it('records signal as the credential source without usernames or passwords', async () => {
    const { sig, result } = start({ ...guest, timeoutMs: 5 });
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: ice(3600) });
    await vi.advanceTimersByTimeAsync(5);
    const failure = await result;
    expect(failure.diagnostics.servers).toEqual({ stun: 1, turn: 1, source: 'signal' });
    expect(JSON.stringify(failure.diagnostics)).not.toContain('secret');
  });
  it('accepts an explicit no-credential refresh and continues STUN-only immediately', () => {
    const turn = { ice: ice(1) };
    const { sig } = start({ ...guest, turn, rejoin: { reuse: true } });
    reply(sig);
    expect(FakePeerConnection.all[0]?.config).toEqual({ iceServers: base });
    expect(turn.ice).toBeUndefined();
  });
  it('stale pairing cannot update shared credentials or create a peer', () => {
    let current = true;
    const turn = { ice: ice(3600) }, old = turn.ice;
    const { sig } = start({ ...guest, turn, isCurrent: () => current });
    current = false;
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: ice(3600) });
    expect(FakePeerConnection.all).toHaveLength(0);
    expect(turn.ice).toBe(old);
  });

  it('ignores an expired refresh reply during a later wait on the same socket', async () => {
    const sig = fakeSignaling(), turn = { ice: ice(1) };
    const opts = { role: 'guest' as const, code: 'ABCD', signaling: sig, iceServers: base, timeoutMs: 100, keepSignaling: true, turn, rejoin: { reuse: true } };
    const first = connectPeer(opts).catch(e => e);
    const oldRequest = sig.sent.find(m => m.t === 'turn');
    await vi.advanceTimersByTimeAsync(100);
    await first;
    void connectPeer({ ...opts, timeoutMs: 5000 }).catch(() => {});
    const currentRequest = sig.sent.filter(m => m.t === 'turn').at(-1);
    expect(currentRequest?.request).not.toBe(oldRequest?.request);
    sig.emit({ t: 'turn', request: oldRequest?.request, ice: ice(3600) });
    expect(FakePeerConnection.all).toHaveLength(0);
    reply(sig, ice(3600));
    expect(FakePeerConnection.all).toHaveLength(1);
  });

  it('accepts the bounded signal source in anonymous failure reports', () => {
    const iceServers = formatConnectIceSummary({ stun: 1, turn: 1, source: 'signal', localRelays: 0, remoteRelays: 1 });
    expect(iceServers).toContain('(signal)');
    expect(isConnectFailureReport({ reason: 'timeout', role: 'guest', elapsedMs: 15000, ice: [], gathering: [], local: [], remote: [], build: 'unknown', browser: 'chromium', iceServers })).toBe(true);
  });

  it('does not open RTC after the quick pairing callback cancels the attempt', () => {
    let current = true;
    const { sig } = start({ role: 'quick', isCurrent: () => current, quick: { build: 'b', pairedTimeoutMs: 15000, onSeat() { current = false; } } });
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', ice: ice(3600) });
    expect(FakePeerConnection.all).toHaveLength(0);
  });
});
