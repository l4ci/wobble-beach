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
});
