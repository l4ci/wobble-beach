import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPeer } from '../../../src/net/webrtc';
import { FakePeerConnection, fakeSignaling } from './fake-webrtc';

/** #3210: the guest of a room whose host is away waits as long as the server says. */
beforeEach(() => { vi.useFakeTimers(); FakePeerConnection.all = []; vi.stubGlobal('RTCPeerConnection', FakePeerConnection); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
function join(wait?: number) {
  const sig = fakeSignaling(), away = vi.fn(), ended = vi.fn();
  void connectPeer({ signaling: sig, iceServers: [], timeoutMs: 15_000, keepSignaling: true, role: 'guest', code: 'ABCD', onHostAway: away }).catch(ended);
  sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', peer: false, ...(wait ? { wait } : {}) });
  return { sig, away, ended };
}

describe('a host who is away', () => {
  it('gets the wait of the server instead of the connect timeout', async () => {
    const t = join(180_000);
    expect(t.away).toHaveBeenCalledWith(true);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(t.ended).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(t.ended).toHaveBeenCalledTimes(1);
  });
  it('gets the connect timeout again once they are back', async () => {
    const t = join(180_000);
    await vi.advanceTimersByTimeAsync(60_000);
    t.sig.emit({ t: 'peer-joined' });
    expect(t.away).toHaveBeenLastCalledWith(false);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.ended).toHaveBeenCalledTimes(1);
  });
  it('changes nothing without a wait', async () => {
    const t = join();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.away).not.toHaveBeenCalled();
    expect(t.ended).toHaveBeenCalledTimes(1);
  });
  it('sends no signal into the empty room, and asks for the relay once the host is there', async () => {
    const sig = fakeSignaling();
    void connectPeer({ signaling: sig, iceServers: [], timeoutMs: 15_000, keepSignaling: true, role: 'guest', code: 'ABCD', turn: {} }).catch(() => {});
    sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', peer: false, wait: 180_000 });
    expect(sig.sent.filter(m => m.t === 'signal' || m.t === 'turn')).toEqual([]);
    sig.emit({ t: 'peer-joined' });
    expect(sig.sent.filter(m => m.t === 'signal' || m.t === 'turn').map(m => m.t)).toEqual(['signal', 'turn']);
    const relay = [{ urls: 'turn:localhost:20101', username: `${Math.floor(Date.now() / 1000) + 3600}:id`, credential: 'x' }];
    sig.emit({ t: 'turn', ice: relay, request: sig.sent.find(m => m.t === 'turn')!.request });
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(FakePeerConnection.all.at(-1)?.config).toEqual({ iceServers: relay });
  });
});
