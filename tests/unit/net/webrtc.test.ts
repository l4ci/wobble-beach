import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NetMsg } from '../../../src/net/protocol';
import { connectPeer, fingerprintOf, ICE_DISCONNECTED_GRACE_MS, ICE_WEAK_MS, PEER_BURST, PEER_RATE, type ConnectCommon, type ConnectOptions, type RejoinOptions } from '../../../src/net/webrtc';
import { FakeDataChannel, fakeSignaling, FakePeerConnection, type ConnectOverrides, type FakeSignaling } from './fake-webrtc';

const flush = () => vi.advanceTimersByTimeAsync(0);
const ICE = [{ urls: 'stun:example.test' }];

function start(sig: FakeSignaling, over: ConnectOverrides = { role: 'host' }) {
  return connectPeer({ signaling: sig, iceServers: ICE, timeoutMs: 15_000, ...over });
}
/** Settles `p` as a pending promise the test inspects later, so a rejection is never unhandled. */
function track<T>(p: Promise<T>) {
  const out: { state: 'pending' | 'ok' | 'err'; value?: T; error?: unknown } = { state: 'pending' };
  p.then(v => { out.state = 'ok'; out.value = v; }, e => { out.state = 'err'; out.error = e; });
  return out;
}

beforeEach(() => {
  vi.useFakeTimers();
  FakePeerConnection.all = [];
  vi.stubGlobal('RTCPeerConnection', FakePeerConnection);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('connectPeer: failures', () => {
  it('times out after 15000 ms without an open DataChannel and closes the PeerConnection', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await vi.advanceTimersByTimeAsync(14_999);
    expect(r.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(r).toMatchObject({ state: 'err', error: { reason: 'timeout' } });
    expect(FakePeerConnection.all[0]!.closed).toBe(true);
  });

  it('times out when the signaling never opens or never answers join', async () => {
    const silent = fakeSignaling();
    const r = track(start(silent, { role: 'guest', code: 'ABCD' }));
    await vi.advanceTimersByTimeAsync(15_000);
    expect(r).toMatchObject({ state: 'err', error: { reason: 'timeout' } });
    expect(silent.sent).toEqual([{ t: 'join', code: 'ABCD' }]);
  });

  it('logs one grouped entry with states and candidate types, never addresses', async () => {
    const group = vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {});
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    const line = 'candidate:1 1 udp 1 203.0.113.9 40000 typ srflx raddr 0.0.0.0 rport 0';
    pc.candidate({ toJSON: () => ({ candidate: line }) });
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'candidate:2 1 udp 1 abc.local 1 typ host' } } });
    pc.setIce('checking');
    pc.setIce('failed');
    await flush();
    expect(r.state).toBe('err');
    expect(group).toHaveBeenCalledTimes(1);
    expect(group.mock.calls[0]![0]).toMatch(/^\[net\] connect failed: ice-failed \(host, \d+ ms\)$/);
    const out = info.mock.calls.map(c => String(c[0])).join('\n');
    expect(out).toContain('checking @');
    expect(out).toContain('local candidates: srflx x1');
    expect(out).toContain('remote candidates: mdns x1');
    expect(out).not.toMatch(/203\.0\.113|abc\.local/);
    vi.restoreAllMocks();
  });

  it('fails at once with ice-failed when ICE fails', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    FakePeerConnection.all[0]!.setIce('failed');
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'ice-failed' } });
    expect(FakePeerConnection.all[0]!.closed).toBe(true);
  });

  it.each(['not-found', 'full'] as const)('fails at once with %s when the server says so', async code => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD' }));
    sig.emit({ t: 'error', code });
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: code } });
  });

  it('fails with room-expired when the server says the room expired', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'error', code: 'expired' });
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'room-expired' } });
  });

  it('fails with signaling-closed when the signaling ends before the channel opens', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.end();
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'signaling-closed' } });
  });

  it('fails with not-found when a guest is handed the host role', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD' }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'host' });
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'not-found' } });
  });
});

describe('connectPeer: reserved challenge', () => {
  it('claims the host reservation through join instead of creating another room', () => {
    const sig = fakeSignaling();
    const options = { signaling: sig, iceServers: ICE, timeoutMs: 15_000, role: 'host', code: 'ABCD', reserved: { seat: 'private-host-seat' } } as ConnectOptions;
    track(connectPeer(options));
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'private-host-seat' }]);
  });
  it.each([false, true])('offers from the reserved host seat when the peer is present (%s first arrival)', async first => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'host', code: 'ABCD', reserved: { seat: 'private-host-seat' } }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'host', peer: !first });
    await flush();
    if (first) {
      expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'private-host-seat' }]);
      sig.emit({ t: 'peer-joined' });
      await flush();
    }
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp' } });
    FakePeerConnection.all[0]!.channel!.open(); await flush();
    expect(r.state).toBe('ok');
  });

  it.each([false, true])('answers from the reserved guest seat regardless of arrival order (%s first arrival)', async first => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD', reserved: { seat: 'private-guest-seat' } }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', peer: !first });
    if (first) sig.emit({ t: 'peer-joined' });
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'host-offer' } }); await flush();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'answer', sdp: 'answer-sdp' } });
    const dc = new FakeDataChannel('wobble'); FakePeerConnection.all[0]!.incoming(dc); dc.open(); await flush();
    expect(r.state).toBe('ok');
  });

  it('waits for the other reserved seat before requesting TURN', async () => {
    const sig = fakeSignaling();
    track(start(sig, { role: 'host', code: 'ABCD', reserved: { seat: 'private-host-seat' }, turn: {} }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'host', peer: false }); await flush();
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'private-host-seat' }]);
    sig.emit({ t: 'peer-joined' });
    const request = sig.sent.find(m => m.t === 'turn');
    expect(request?.t).toBe('turn');
    if (request?.t !== 'turn') throw new Error('TURN request missing');
    sig.emit({ t: 'turn', request: request.request, ice: [{ urls: 'turn:relay.test', username: 'u', credential: 'p' }] }); await flush();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp' } });
    expect(FakePeerConnection.all[0]!.config).toMatchObject({ iceServers: [ICE[0], { urls: 'turn:relay.test', username: 'u', credential: 'p' }] });
  });

  it('connects two players who got access from different relays (#3004)', async () => {
    const relays = { host: { urls: ['turn:turn.cloudflare.com:3478?transport=udp'], username: 'opaque', credential: 'c' }, guest: { urls: ['turn:relay.test:3478?transport=udp'], username: '1800000300:id', credential: 'o' } };
    const sides = (['host', 'guest'] as const).map(role => { const sig = fakeSignaling(); return { role, sig, r: track(start(sig, { role, code: 'ABCD', reserved: { seat: `${role}-seat` }, turn: {} })) }; });
    const [host, guest] = sides as [typeof sides[0], typeof sides[0]];
    for (const { role, sig } of sides) {
      sig.emit({ t: 'joined', code: 'ABCD', role, peer: true }); await flush();
      const request = sig.sent.find(m => m.t === 'turn');
      if (request?.t !== 'turn') throw new Error('TURN request missing');
      sig.emit({ t: 'turn', request: request.request, ice: [relays[role]] }); await flush();
    }
    const last = (sig: FakeSignaling) => { const m = sig.sent.at(-1); if (m?.t !== 'signal') throw new Error('signal missing'); return m; };
    guest.sig.emit(last(host.sig)); await flush();
    host.sig.emit(last(guest.sig)); await flush();
    const pcs = (['host', 'guest'] as const).map(role => FakePeerConnection.all.find(pc => JSON.stringify(pc.config).includes(relays[role].urls[0]!))!);
    expect(pcs[0]).not.toBe(pcs[1]);
    pcs[0]!.channel!.open(); const dc = new FakeDataChannel('wobble'); pcs[1]!.incoming(dc); dc.open(); await flush();
    expect([host.r.state, guest.r.state]).toEqual(['ok', 'ok']);
  });

  it('refuses a reserved join if the server assigns the other role', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'host', code: 'ABCD', reserved: { seat: 'private-host-seat' } }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', peer: true }); await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'not-found' } });
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'private-host-seat' }]);
  });

});

describe('connectPeer: host', () => {
  it('creates a room, offers when the guest arrives and resolves when the channel opens', async () => {
    const sig = fakeSignaling();
    const rooms: string[] = [];
    const r = track(start(sig, { role: 'host', onRoom: c => rooms.push(c) }));
    expect(sig.sent).toEqual([{ t: 'create' }]);
    sig.emit({ t: 'room', code: 'ABCD' });
    expect(rooms).toEqual(['ABCD']);
    sig.emit({ t: 'peer-joined' });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    expect(pc.config).toMatchObject({ iceServers: ICE });
    expect(pc.channel!.options?.ordered).toBe(true);
    expect(pc.channel!.options?.maxRetransmits).toBeUndefined();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp' } });

    pc.candidate({ candidate: 'cand-1', toJSON() { return { candidate: 'cand-1' }; } });
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'cand-1' } } });
    sig.emit({ t: 'signal', data: { kind: 'answer', sdp: 'ans' } });
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'remote-1' } } });
    await flush();
    expect(pc.remote).toEqual({ type: 'answer', sdp: 'ans' });
    expect(pc.added).toEqual([{ candidate: 'remote-1' }]);

    expect(r.state).toBe('pending');
    pc.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
  });
});

describe('connectPeer: guest', () => {
  it('joins, answers the offer, queues early candidates and resolves on the incoming channel', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD' }));
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD' }]);
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'early' } } });
    await flush();
    expect(pc.added).toEqual([]);
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'off' } });
    await flush();
    expect(pc.remote).toEqual({ type: 'offer', sdp: 'off' });
    expect(pc.added).toEqual([{ candidate: 'early' }]);
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'answer', sdp: 'answer-sdp' } });
    const ch = new FakeDataChannel('wobble');
    pc.incoming(ch);
    ch.open();
    await flush();
    expect(r.state).toBe('ok');
  });
});

describe('connectPeer: a session that lives on (keepSignaling) and rejoin', () => {
  it('leaves the signaling open once the channel is up', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'host', keepSignaling: true }));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    FakePeerConnection.all[0]!.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
    expect(sig.closeCalled).toBe(false);
  });
  const ready = (sig: FakeSignaling) => sig.sent.flatMap(m => (m.t === 'signal' && m.data.kind === 'ready' ? [m.data.listener] : []));
  const guestIn = (reuse = true, abort?: AbortSignal) => {
    const sig = fakeSignaling();
    return { sig, r: track(start(sig, { role: 'guest', code: 'ABCD', keepSignaling: true, rejoin: { reuse }, abort })) };
  };
  const hostIn = (rejoin: RejoinOptions = { reuse: true }) => {
    const sig = fakeSignaling();
    return { sig, r: track(start(sig, { role: 'host', code: 'ABCD', keepSignaling: true, rejoin })) };
  };

  it('a rejoining guest never leaves the room: it listens and says ready; a lost room fails at once with not-found', async () => {
    const { sig, r } = guestIn();
    expect(sig.sent).toEqual([{ t: 'signal', data: { kind: 'ready', listener: expect.any(Number) } }]);
    expect(FakePeerConnection.all).toHaveLength(1);
    sig.emit({ t: 'peer-left' });
    sig.emit({ t: 'error', code: 'not-found' });
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'not-found' } });
    expect(sig.closeCalled).toBe(false);
  });
  it('a guest says ready again when the host joins, also when its first ready reached the old socket without an error', async () => {
    const { sig, r } = guestIn();
    sig.emit({ t: 'peer-left' });   // the host's old socket, which took the first ready, is gone
    sig.emit({ t: 'peer-joined' });
    const [first, second] = ready(sig);
    expect(second).not.toBe(first);
    expect(FakePeerConnection.all[0]!.closed).toBe(true);   // and listens anew for it
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'off', listener: second } });
    await flush();
    expect(FakePeerConnection.all[1]!.remote).toEqual({ type: 'offer', sdp: 'off' });
    expect(r.state).toBe('pending');
  });
  it('a relay that finds nobody is no failure', async () => {
    const { sig, r } = guestIn();
    sig.emit({ t: 'error', code: 'bad-request' });
    await flush();
    expect(r.state).toBe('pending');
  });
  it('a guest answers only the offer to its current listener', async () => {
    const { sig } = guestIn();
    const [first] = ready(sig);
    sig.emit({ t: 'peer-joined' });
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'old', listener: first } });
    await flush();
    expect(FakePeerConnection.all[1]!.remote).toBeNull();
    expect(sig.sent.some(m => m.t === 'signal' && m.data.kind === 'answer')).toBe(false);
  });
  it('a guest that gets a second offer to the same listener starts over: the host retried', async () => {
    const { sig, r } = guestIn();
    const [id] = ready(sig);
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'one', listener: id } });
    await flush();
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'two', listener: id } });
    await flush();
    expect(FakePeerConnection.all[0]!.closed).toBe(true);
    expect(FakePeerConnection.all[1]!.remote).toEqual({ type: 'offer', sdp: 'two' });
    expect(r.state).toBe('pending');
  });
  it('a candidate of a connection the other side replaced does not end the rejoin', async () => {
    const { sig, r } = guestIn();
    const [id] = ready(sig);
    vi.spyOn(FakePeerConnection.prototype, 'addIceCandidate').mockRejectedValue(new Error('unknown ufrag'));
    sig.emit({ t: 'signal', data: { kind: 'ice', candidate: { candidate: 'stale' } } });
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'off', listener: id } });
    await flush();
    expect(r.state).toBe('pending');
    vi.restoreAllMocks();
  });
  it.each(['host', 'guest'] as const)('a guest on a new socket joins the code and says ready in whichever seat it gets (%s)', seat => {
    const { sig } = guestIn(false);
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD' }]);
    sig.emit({ t: 'joined', code: 'ABCD', role: seat });
    expect(ready(sig)).toHaveLength(1);
  });
  it('a rejoin on a new socket presents the seat token the server gave, as guest and as host', () => {
    const guest = fakeSignaling();
    track(start(guest, { role: 'guest', code: 'ABCD', keepSignaling: true, rejoin: { reuse: false, seat: 'tok-g' } }));
    expect(guest.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'tok-g' }]);
    const host = fakeSignaling();
    track(start(host, { role: 'host', code: 'ABCD', keepSignaling: true, rejoin: { reuse: false, seat: 'tok-h' } }));
    expect(host.sent).toEqual([{ t: 'join', code: 'ABCD', seat: 'tok-h' }]);
  });
  it('a rejoining host (its socket died: new socket, joins the code) offers on ready, not on peer-joined, naming the listener', async () => {
    const { sig } = hostIn({ reuse: false });
    expect(sig.sent).toEqual([{ t: 'join', code: 'ABCD' }]);
    sig.emit({ t: 'joined', code: 'ABCD', role: 'host' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    expect(FakePeerConnection.all).toHaveLength(0);
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 7 } });
    await flush();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp', listener: 7 } });
  });
  it('a host already offering answers a new ready with a fresh offer: the first one went unanswered', async () => {
    const { sig, r } = hostIn({ reuse: true, peerReady: 7 });
    await flush();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp', listener: 7 } });
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 8 } });
    await flush();
    expect(FakePeerConnection.all[0]!.closed).toBe(true);
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp', listener: 8 } });
    expect(r.state).toBe('pending');
  });
  it('a ready arriving while the host still prepares its offer replaces it; the dead one is no failure and sends nothing', async () => {
    const { sig, r } = hostIn();
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 1 } });
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 2 } });
    await flush();
    const offers = sig.sent.filter(m => m.t === 'signal' && m.data.kind === 'offer');
    expect(offers).toEqual([{ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp', listener: 2 } }]);
    expect(r.state).toBe('pending');
  });
  it('an aborted rejoin closes its connection, leaves the socket open and reports no failure (#2931)', async () => {
    const stop = new AbortController(), logged = vi.spyOn(console, 'groupCollapsed').mockImplementation(() => {});
    const { sig, r } = guestIn(true, stop.signal);
    await flush();
    const pc = FakePeerConnection.all.at(-1)!;
    stop.abort();
    await flush();
    expect(r.error).toMatchObject({ reason: 'signaling-closed' });
    expect(pc.closed).toBe(true);
    expect(sig.closeCalled).toBe(false);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });
  it('a host on its open socket offers only once it heard a ready, and tells the guest that it looks for it', async () => {
    const { sig } = hostIn({ reuse: true });
    await flush();
    expect(sig.sent).toEqual([{ t: 'signal', data: { kind: 'ready', listener: 0 } }]);
    expect(FakePeerConnection.all).toHaveLength(0);
  });
  it('a host that heard a ready before offers to it and asks again: that guest may have stopped listening', async () => {
    const { sig } = hostIn({ reuse: true, peerReady: 7 });
    await flush();
    expect(sig.sent.map(m => (m.t === 'signal' ? [m.data.kind, 'listener' in m.data ? m.data.listener : null] : m.t)).slice(0, 2)).toEqual([['ready', 0], ['offer', 7]]);
  });
  it('a rejoining host makes no offer to a ready without a listener', async () => {
    const { sig } = hostIn({ reuse: true });
    sig.emit({ t: 'signal', data: { kind: 'ready', listener: 0 } });
    await flush();
    expect(FakePeerConnection.all).toHaveLength(0);
  });
  it('a first connect keeps its plain offer, without a listener', async () => {
    const sig = fakeSignaling();
    track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    expect(sig.sent.at(-1)).toStrictEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp' } });
  });
});

describe('PeerLink', () => {
  async function connected() {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    pc.channel!.open();
    await flush();
    return { sig, pc, link: r.value! };
  }

  it('1864 keeps only the first 256 messages without a listener, drains them in order and bounds later gaps too', async () => {
    const { pc, link } = await connected();
    const got: NetMsg[] = [];
    for (let n = 0; n < 257; n++) pc.channel!.receive(JSON.stringify({ t: 'ping', n }));
    const off = link.channel.onMessage(m => got.push(m));
    await flush();
    expect(got).toHaveLength(256);
    expect(got).toEqual(Array.from({ length: 256 }, (_, n) => ({ t: 'ping', n })));
    pc.channel!.receive('{"t":"ping","n":999}');
    expect(got.at(-1)).toEqual({ t: 'ping', n: 999 });
    off();
    for (let n = 1000; n < 1257; n++) pc.channel!.receive(JSON.stringify({ t: 'ping', n }));
    const later: NetMsg[] = [];
    link.channel.onMessage(m => later.push(m));
    await flush();
    expect(later).toEqual(Array.from({ length: 256 }, (_, n) => ({ t: 'ping', n: n + 1000 })));
  });

  it('gives what waited to every listener that attaches in the same turn, before anything newer (#2970)', async () => {
    const { pc, link } = await connected();
    pc.channel!.receive('{"t":"ping","n":1}');
    const first: NetMsg[] = [], second: NetMsg[] = [];
    link.channel.onMessage(m => first.push(m));
    link.channel.onMessage(m => second.push(m));
    pc.channel!.receive('{"t":"ping","n":2}');
    await flush();
    expect(first).toEqual([{ t: 'ping', n: 1 }, { t: 'ping', n: 2 }]);
    expect(second).toEqual(first);
  });

  it('1864 drops oversized text before parsing, with and without a listener, and accepts the size boundary', async () => {
    const { pc, link } = await connected();
    const boundary = '{"t":"ping","n":1}'.padEnd(16_384, ' ');
    const got: NetMsg[] = [];
    const parse = vi.spyOn(JSON, 'parse');
    try {
      pc.channel!.receive(`${boundary} `);
      const off = link.channel.onMessage(m => got.push(m));
      pc.channel!.receive(`${boundary} `);
      expect(parse).not.toHaveBeenCalled();
      expect(got).toEqual([]);
      pc.channel!.receive(boundary);
      expect(got).toEqual([{ t: 'ping', n: 1 }]);
      off();
      pc.channel!.receive(boundary);
      const buffered: NetMsg[] = [];
      link.channel.onMessage(m => buffered.push(m));
      await flush();
      expect(buffered).toEqual([{ t: 'ping', n: 1 }]);
    } finally { parse.mockRestore(); }
  });

  it('sends NetMsg as JSON and delivers received ones, also those that came before the first listener', async () => {
    const { pc, link } = await connected();
    link.channel.send({ t: 'ping', n: 1 });
    expect(pc.channel!.sent).toEqual(['{"t":"ping","n":1}']);
    pc.channel!.receive('{"t":"ping","n":1}');
    const got: NetMsg[] = [];
    const off = link.channel.onMessage(m => got.push(m));
    await flush();
    expect(got).toEqual([{ t: 'ping', n: 1 }]);
    pc.channel!.receive('{"t":"checksum","tick":30,"sum":1,"inputs":2}');
    pc.channel!.receive('not json');
    off();
    pc.channel!.receive('{"t":"ping","n":1}');
    expect(got).toEqual([{ t: 'ping', n: 1 }, { t: 'checksum', tick: 30, sum: 1, inputs: 2 }]);
  });

  it('clear order of pause messages: the link', async () => {
    const { pc, link } = await connected();
    let got = 0, closed = 0;
    link.channel.onMessage(() => got++);
    link.onClose(() => closed++);
    const say = (count: number) => { for (let n = 0; n < count; n++) pc.channel!.receive('{"t":"pause-point","match":1}'); };
    say(PEER_BURST);
    for (let s = 0; s < 10; s++) { vi.advanceTimersByTime(1000); say(PEER_RATE); }
    expect([got, closed]).toEqual([PEER_BURST + 10 * PEER_RATE, 0]);
    vi.advanceTimersByTime(60_000);
    say(PEER_BURST);
    expect(closed).toBe(0);
    got = 0;
    say(2);
    expect([got, closed, pc.closed]).toEqual([0, 1, true]);
  });

  it('closes the signaling once connected, calls onClose when the channel closes, and close() closes the PeerConnection', async () => {
    const { sig, pc, link } = await connected();
    expect(sig.closeCalled).toBe(true);
    let closed = 0;
    link.onClose(() => closed++);
    pc.channel!.close();
    expect(closed).toBe(1);
    link.close();
    expect(pc.closed).toBe(true);
    expect(closed).toBe(1);
  });

  it('ICE disconnected that lasts past the grace ends the link; one that recovers does not', async () => {
    const { pc, link } = await connected();
    let closed = 0;
    link.onClose(() => closed++);
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_DISCONNECTED_GRACE_MS - 1);
    pc.setIce('connected');
    vi.advanceTimersByTime(ICE_DISCONNECTED_GRACE_MS * 2);
    expect(closed).toBe(0);
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_DISCONNECTED_GRACE_MS - 1);
    expect(closed).toBe(0);
    vi.advanceTimersByTime(1);
    expect(closed).toBe(1);
  });

  it('closes its connection when it gives the link up, so the other side cannot go back to it (#2931)', async () => {
    const { pc, link } = await connected();
    let closed = 0;
    link.onClose(() => closed++);
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_DISCONNECTED_GRACE_MS - 1);
    expect(pc.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(pc.closed).toBe(true);
    link.close();
    expect(closed).toBe(1);
  });

  it('says weak after 1 s of ICE disconnected and takes it back when the path recovers; a shorter one stays silent (#2931)', async () => {
    const { pc, link } = await connected();
    const said: boolean[] = [];
    link.onWeak(weak => said.push(weak));
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_WEAK_MS - 1);
    pc.setIce('connected');
    vi.advanceTimersByTime(ICE_WEAK_MS);
    expect(said).toEqual([]);
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_WEAK_MS);
    expect(said).toEqual([true]);
    pc.setIce('connected');
    expect(said).toEqual([true, false]);
    link.close();
    pc.setIce('disconnected');
    vi.advanceTimersByTime(ICE_DISCONNECTED_GRACE_MS);
    expect(said).toEqual([true, false]);
  });

  it('counts the silence from the last message of the other side (#2931)', async () => {
    const { pc, link } = await connected();
    vi.advanceTimersByTime(700);
    expect(link.silentMs()).toBe(700);
    pc.channel!.receive(JSON.stringify({ t: 'pong', n: 1 }));
    vi.advanceTimersByTime(200);
    expect(link.silentMs()).toBe(200);
  });

  it('reports the type of the local candidate of the selected pair', async () => {
    const { pc, link } = await connected();
    pc.stats = [
      { type: 'local-candidate', id: 'L1', candidateType: 'host' },
      { type: 'local-candidate', id: 'L2', candidateType: 'srflx' },
      { type: 'candidate-pair', id: 'P1', state: 'succeeded', nominated: true, localCandidateId: 'L1' },
      { type: 'candidate-pair', id: 'P2', state: 'failed', nominated: false, localCandidateId: 'L2' },
    ];
    expect(await link.pairType()).toBe('host');
    pc.stats = [];
    expect(await link.pairType()).toBe('unknown');
  });

  it('counts a peer-reflexive local candidate against a host remote as the LAN', async () => {
    // Under load ICE can nominate a prflx local candidate (learned from the peer's check) on the same network.
    const { pc, link } = await connected();
    const pairWith = (local: string, remote: string) => [
      { type: 'local-candidate', id: 'L', candidateType: local },
      { type: 'remote-candidate', id: 'R', candidateType: remote },
      { type: 'transport', id: 'T', selectedCandidatePairId: 'P' },
      { type: 'candidate-pair', id: 'P', state: 'succeeded', nominated: true, localCandidateId: 'L', remoteCandidateId: 'R' },
    ];
    pc.stats = pairWith('prflx', 'host');
    expect(await link.pairType()).toBe('host');
    // Not the LAN: a hole-punched pair, STUN or TURN on either end.
    pc.stats = pairWith('prflx', 'prflx');
    expect(await link.pairType()).toBe('prflx');
    pc.stats = pairWith('prflx', 'srflx');
    expect(await link.pairType()).toBe('prflx');
    pc.stats = pairWith('host', 'relay');
    expect(await link.pairType()).toBe('relay');
    pc.stats = pairWith('srflx', 'host');
    expect(await link.pairType()).toBe('srflx');
  });

  it.each([
    ['host', 'host', { protocol: 'udp' }, { kind: 'direct', transport: 'udp' }],
    ['prflx', 'host', { protocol: 'udp' }, { kind: 'direct', transport: 'udp' }],
    // A public IPv6 address is a host candidate too: the other side was reached at its public address, so this is not one network.
    ['host', 'srflx', { protocol: 'udp' }, { kind: 'net', transport: 'udp' }],
    ['srflx', 'prflx', { protocol: 'tcp' }, { kind: 'net', transport: 'tcp' }],
    ['relay', 'srflx', { protocol: 'udp', relayProtocol: 'tls' }, { kind: 'relay', transport: 'tcp' }],
    ['relay', 'srflx', { protocol: 'udp', relayProtocol: 'udp' }, { kind: 'relay', transport: 'udp' }],
    ['host', 'relay', {}, { kind: 'relay', transport: null }],
    ['host', 'host', { protocol: 'quic', address: '192.0.2.7' }, { kind: 'direct', transport: null }],
  ])('names the path of a %s to %s pair without an address (#2967)', async (local, remote, more, path) => {
    const { pc, link } = await connected();
    pc.stats = [
      { type: 'local-candidate', id: 'L', candidateType: local, ...more },
      { type: 'remote-candidate', id: 'R', candidateType: remote, address: '198.51.100.4' },
      { type: 'transport', id: 'T', selectedCandidatePairId: 'P' },
      { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
    ];
    expect(await link.path()).toEqual(path);
  });

  it.each([
    ['192.168.1.20', '192.168.1.31', 'lan'], ['10.0.0.4', '172.31.9.9', 'lan'], ['169.254.3.1', '169.254.8.2', 'lan'],
    ['fe80::1c2a%en0', 'fe80::99', 'lan'], ['fd12:3456::1', 'fd12:3456::2', 'lan'],
    ['172.32.0.1', '192.168.1.31', 'direct'], ['100.64.0.9', '100.64.0.10', 'direct'],   // public, and a provider's shared range
    ['2001:db8::7', '2001:db8:1::9', 'direct'], ['192.168.1.20', '203.0.113.9', 'direct'],
    ['7d0c1f7e-6a3b-4d57-8f6a-0b1c2d3e4f50.local', '192.168.1.31', 'direct'], ['192.168.1.20', undefined, 'direct'], ['10.example', '10.0.0.1', 'direct'],
  ])('proves one network from both addresses only: %s to %s is %s (#2967)', async (near, far, kind) => {
    const { pc, link } = await connected();
    pc.stats = [
      { type: 'local-candidate', id: 'L', candidateType: 'host', protocol: 'udp', address: near },
      { type: 'remote-candidate', id: 'R', candidateType: 'prflx', address: far },
      { type: 'transport', id: 'T', selectedCandidatePairId: 'P' },
      { type: 'candidate-pair', id: 'P', localCandidateId: 'L', remoteCandidateId: 'R' },
    ];
    expect(await link.path()).toEqual({ kind, transport: 'udp' });
  });

  it('says unknown while the browser reports no pair', async () => {
    const { pc, link } = await connected();
    pc.stats = [];
    expect(await link.path()).toEqual({ kind: 'unknown', transport: null });
  });
});

describe('connectPeer: the other side finishes first', () => {
  /** Host with both descriptions exchanged, its channel still connecting. */
  async function hostExchanged() {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    sig.emit({ t: 'signal', data: { kind: 'answer', sdp: 'ans' } });
    await flush();
    return { sig, r, pc: FakePeerConnection.all[0]! };
  }
  /** Guest that has answered, its channel still connecting. */
  async function guestExchanged() {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD' }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'off' } });
    await flush();
    return { sig, r, pc: FakePeerConnection.all[0]! };
  }
  const opens = {
    host: ({ pc }: { pc: FakePeerConnection }) => pc.channel!.open(),
    guest: ({ pc }: { pc: FakePeerConnection }) => { const ch = new FakeDataChannel('wobble'); pc.incoming(ch); ch.open(); },
  };
  const exchanged = { host: hostExchanged, guest: guestExchanged };

  it.each(['host', 'guest'] as const)('%s: peer-left before the local channel opens does not end the connection', async role => {
    const s = await exchanged[role]();
    s.sig.emit({ t: 'peer-left' });
    await flush();
    expect(s.r.state).toBe('pending');
    expect(s.pc.closed).toBe(false);
    opens[role](s);
    await flush();
    expect(s.r.state).toBe('ok');
    expect(s.pc.closed).toBe(false);
  });

  it.each(['host', 'guest'] as const)('%s: the signaling closing before the local channel opens does not end the connection', async role => {
    const s = await exchanged[role]();
    s.sig.end();
    await flush();
    expect(s.r.state).toBe('pending');
    opens[role](s);
    await flush();
    expect(s.r.state).toBe('ok');
  });

  it.each(['host', 'guest'] as const)('%s: a trailing relay bad-request does not end the connection', async role => {
    const s = await exchanged[role]();
    s.sig.emit({ t: 'peer-left' });
    s.sig.emit({ t: 'error', code: 'bad-request' });
    await flush();
    expect(s.r.state).toBe('pending');
    opens[role](s);
    await flush();
    expect(s.r.state).toBe('ok');
  });

  it.each(['host', 'guest'] as const)('%s: after peer-left only ICE failure or the deadline end it', async role => {
    const s = await exchanged[role]();
    s.sig.emit({ t: 'peer-left' });
    s.pc.setIce('failed');
    await flush();
    expect(s.r).toMatchObject({ state: 'err', error: { reason: 'ice-failed' } });

    const t = await exchanged[role]();
    t.sig.emit({ t: 'peer-left' });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.r).toMatchObject({ state: 'err', error: { reason: 'timeout' } });
  });

  it('a guest still fails with not-found when the host leaves before any offer', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'guest', code: 'ABCD' }));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    sig.emit({ t: 'peer-left' });
    await flush();
    expect(r).toMatchObject({ state: 'err', error: { reason: 'not-found' } });
  });

  it('a host whose guest leaves before answering waits for the next guest', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    sig.emit({ t: 'peer-left' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    expect(r.state).toBe('pending');
    expect(FakePeerConnection.all[0]!.closed).toBe(true);
    FakePeerConnection.all[1]!.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
  });
});

describe('connectPeer: quick match', () => {
  const quickOpts = (seats: string[] = []) => ({
    role: 'quick' as const, timeoutMs: 0,
    quick: { build: 'b1', pairedTimeoutMs: 15_000, onSeat: (role: 'host' | 'guest', code: string) => { seats.push(`${role}:${code}`); } },
  });

  it('sends quick and, once seated by room, waits as host without a deadline and offers on peer-joined', async () => {
    const sig = fakeSignaling();
    const seats: string[] = [];
    const r = track(start(sig, quickOpts(seats)));
    expect(sig.sent).toEqual([{ t: 'quick', build: 'b1' }]);
    sig.emit({ t: 'room', code: 'ABCD' });
    expect(seats).toEqual(['host:ABCD']);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(r.state).toBe('pending');
    sig.emit({ t: 'peer-joined' });
    await flush();
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'offer', sdp: 'offer-sdp' } });
    FakePeerConnection.all[0]!.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
  });

  it('listens as guest after joined', async () => {
    const sig = fakeSignaling();
    const seats: string[] = [];
    const r = track(start(sig, quickOpts(seats)));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    expect(seats).toEqual(['guest:ABCD']);
    sig.emit({ t: 'signal', data: { kind: 'offer', sdp: 'off' } });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    expect(sig.sent.at(-1)).toEqual({ t: 'signal', data: { kind: 'answer', sdp: 'answer-sdp' } });
    const ch = new FakeDataChannel('wobble');
    pc.incoming(ch); ch.open();
    await flush();
    expect(r.state).toBe('ok');
  });

  it('ends 15000 ms after the pairing with timeout, for host and guest', async () => {
    const host = fakeSignaling(), guest = fakeSignaling();
    const h = track(start(host, quickOpts())), g = track(start(guest, quickOpts()));
    host.emit({ t: 'room', code: 'ABCD' }); host.emit({ t: 'peer-joined' });
    guest.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    await vi.advanceTimersByTimeAsync(14_999);
    expect([h.state, g.state]).toEqual(['pending', 'pending']);
    await vi.advanceTimersByTimeAsync(1);
    expect([h.state, g.state]).toEqual(['err', 'err']);
    expect(h.error).toMatchObject({ reason: 'timeout' });
    expect(g.error).toMatchObject({ reason: 'timeout' });
  });

  it('fails with peer-left when the other side leaves before the channel opens', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, quickOpts()));
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
    sig.emit({ t: 'peer-left' });
    await flush();
    expect(r.error).toMatchObject({ reason: 'peer-left' });
  });

  it('fails with queue-full', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, quickOpts()));
    sig.emit({ t: 'error', code: 'queue-full' });
    await flush();
    expect(r.error).toMatchObject({ reason: 'queue-full' });
  });
});

describe('connectPeer: ranked (#1330)', () => {
  const TICKET = { id: 'T1', side: 0, mode: 'online', seed: 5, rules: {}, initialFrame: 0, version: 'v', expiresAt: 0, declared: {} } as never;
  const rankedOpts = (tickets: unknown[] = []): ConnectOverrides => ({
    role: 'ranked', timeoutMs: 0,
    ranked: { build: 'b1', pairedTimeoutMs: 15_000, onSeat: () => {}, pass: 'P1', onTicket: (t: unknown) => { tickets.push(t); } },
  });

  it('#1437 AC-2: the options cannot be a quick and a ranked search at once, and a ranked one names no playlist', () => {
    const quick = { build: 'b1', pairedTimeoutMs: 1, onSeat: () => {} }, ranked = { ...quick, pass: 'P1', onTicket: () => {} };
    const common = { signaling: fakeSignaling(), iceServers: [], timeoutMs: 0 }, playlist = {} as NonNullable<ConnectCommon['playlist']>;
    // Built first, then assigned: no excess-property check, so only the union's `Without` fields refuse them.
    const both = { ...common, quick, ranked }, event = { ...common, ranked, playlist };
    // @ts-expect-error a quick search takes no ranked pass
    const quickRanked: ConnectOptions = { ...both, role: 'quick' as const };
    // @ts-expect-error a ranked search is no quick search too
    const rankedQuick: ConnectOptions = { ...both, role: 'ranked' as const };
    // @ts-expect-error a ranked socket sends no playlist
    const rankedEvent: ConnectOptions = { ...event, role: 'ranked' as const };
    const legal: ConnectOptions[] = [{ ...common, role: 'quick', quick }, { ...common, role: 'ranked', ranked }];
    expect([quickRanked, rankedQuick, rankedEvent, ...legal].map(o => o.role)).toEqual(['quick', 'ranked', 'ranked', 'quick', 'ranked']);
  });

  it('sends ranked with the pass instead of quick', () => {
    const sig = fakeSignaling();
    track(start(sig, rankedOpts()));
    expect(sig.sent).toEqual([{ t: 'ranked', build: 'b1', pass: 'P1' }]);
  });

  it('2926 hands on whether somebody waits in the other ranked mode', () => {
    const sig = fakeSignaling(), heard: boolean[] = [], opts = rankedOpts();
    track(start(sig, { ...opts, ranked: { ...opts.ranked, onOtherMode: (waiting: boolean) => { heard.push(waiting); } } } as ConnectOverrides));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'ranked-other', waiting: true }); sig.emit({ t: 'ranked-other', waiting: false });
    expect(heard).toEqual([true, false]);
  });

  it('hands the ticket on, also after the channel is open', async () => {
    const sig = fakeSignaling(), tickets: unknown[] = [];
    const r = track(start(sig, rankedOpts(tickets)));
    sig.emit({ t: 'room', code: 'ABCD' }); sig.emit({ t: 'peer-joined' });
    sig.emit({ t: 'ticket', ticket: TICKET });
    await flush();
    FakePeerConnection.all[0]!.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
    sig.emit({ t: 'ticket', ticket: TICKET });
    expect(tickets).toEqual([TICKET, TICKET]);
  });

  it.each(['ranked-pass', 'ranked-failed'] as const)('fails with %s', async code => {
    const sig = fakeSignaling();
    const r = track(start(sig, rankedOpts()));
    sig.emit({ t: 'error', code });
    await flush();
    expect(r.error).toMatchObject({ reason: code });
  });
});

it('preserves TURN credentials and leaves direct candidates eligible', async () => {
  const sig = fakeSignaling();
  const servers = [...ICE, { urls: ['turn:relay.example:3478?transport=udp'], username: '3600:random', credential: 'derived' }];
  const r = track(start(sig, { role: 'host', iceServers: servers }));
  sig.emit({ t: 'room', code: 'ABCD' }); sig.emit({ t: 'peer-joined' }); await flush();
  const pc = FakePeerConnection.all[0]!;
  expect(pc.config).toEqual({ iceServers: servers }); // Default policy is all: host/srflx retain ICE priority.
  pc.stats = [{ id: 'transport', type: 'transport', selectedCandidatePairId: 'pair' },
    { id: 'pair', type: 'candidate-pair', localCandidateId: 'local', remoteCandidateId: 'remote' },
    { id: 'local', candidateType: 'relay' }, { id: 'remote', candidateType: 'srflx' }];
  pc.channel!.open(); await flush();
  expect(r.state).toBe('ok'); expect(await r.value!.pairType()).toBe('relay');
});

describe('the peer fingerprint (issue 710)', () => {
  it('reads every fingerprint line of a description, normalised and sorted, and null without one', () => {
    expect(fingerprintOf('v=0\r\na=fingerprint:SHA-256 ab:cd:EF\r\nm=application 9\r\na=fingerprint:sha-256 AB:CD:ef\r\n')).toBe('sha-256 AB:CD:EF');
    expect(fingerprintOf('a=fingerprint:sha-256 01:02\na=fingerprint:sha-1 FF:00\n')).toBe('sha-1 FF:00,sha-256 01:02');
    expect(fingerprintOf('v=0\r\nm=application 9\r\n')).toBeNull();
    expect(fingerprintOf(undefined)).toBeNull();
  });

  it('uses the given certificate for the connection and exposes the remote fingerprint once open', async () => {
    const sig = fakeSignaling();
    const certificate = { expires: 1 } as unknown as RTCCertificate;
    const r = track(start(sig, { role: 'host', certificate }));
    sig.emit({ t: 'room', code: 'ABCD' });
    sig.emit({ t: 'peer-joined' });
    await flush();
    const pc = FakePeerConnection.all[0]!;
    expect(pc.config).toEqual({ iceServers: ICE, certificates: [certificate] });
    sig.emit({ t: 'signal', data: { kind: 'answer', sdp: 'v=0\r\na=fingerprint:sha-256 0A:0B\r\n' } });
    await flush();
    pc.channel!.open();
    await flush();
    expect(r.state).toBe('ok');
    expect(r.value!.remoteFingerprint).toBe('sha-256 0A:0B');
  });
});

describe('2581 onNegotiating: when the negotiation with the other side begins', () => {
  it('a host is told when the guest arrives, not when the room is made, and only once per guest', async () => {
    const sig = fakeSignaling(), marks: number[] = [];
    track(connectPeer({ signaling: sig, iceServers: ICE, timeoutMs: 600_000, role: 'host', onNegotiating: () => marks.push(Date.now()) }));
    const t0 = Date.now();
    sig.emit({ t: 'room', code: 'ABCD' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(marks).toEqual([]);
    sig.emit({ t: 'peer-joined' }); await flush();
    expect(marks).toEqual([t0 + 60_000]);
    sig.emit({ t: 'peer-left' }); await vi.advanceTimersByTimeAsync(5_000);   // the first guest leaves; the next one is a new negotiation
    sig.emit({ t: 'peer-joined' }); await flush();
    expect(marks).toEqual([t0 + 60_000, t0 + 65_000]);
  });
  it('3248 a host is told when the guest it negotiates with leaves before the link is open', async () => {
    const sig = fakeSignaling(), said: string[] = [];
    track(connectPeer({ signaling: sig, iceServers: ICE, timeoutMs: 600_000, role: 'host', onNegotiating: () => said.push('here'), onPeerGone: () => said.push('gone') }));
    sig.emit({ t: 'room', code: 'ABCD' }); sig.emit({ t: 'peer-joined' }); await flush();
    sig.emit({ t: 'peer-left' }); await flush();
    expect(said).toEqual(['here', 'gone']);
  });
  it('a guest is told when the host answered the join', async () => {
    const sig = fakeSignaling(), marks: number[] = [];
    track(start(sig, { role: 'guest', code: 'ABCD', onNegotiating: () => marks.push(Date.now()) }));
    await vi.advanceTimersByTimeAsync(2_000);
    expect(marks).toEqual([]);
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' }); await flush();
    expect(marks).toEqual([Date.now()]);
  });
  it('a throwing mark does not change the connect', async () => {
    const sig = fakeSignaling();
    const r = track(start(sig, { role: 'host', onNegotiating: () => { throw new Error('boom'); } }));
    sig.emit({ t: 'room', code: 'ABCD' }); sig.emit({ t: 'peer-joined' }); await flush();
    expect(r.state).toBe('pending');
    expect(FakePeerConnection.all).toHaveLength(1);
  });
});
