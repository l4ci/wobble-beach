import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { connectPeer } from '../../../src/net/webrtc';
import { FakePeerConnection, fakeSignaling } from './fake-webrtc';

const event = weeklyEventAt(1767571200000), serverTime = event.startsAt + 1000;
beforeEach(() => { vi.useFakeTimers(); FakePeerConnection.all = []; vi.stubGlobal('RTCPeerConnection', FakePeerConnection); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('sends event identity separately from build and refuses missing old-server metadata before SDP', async () => {
  const sig = fakeSignaling();
  const result = connectPeer({ role: 'quick', playlist: event, signaling: sig, iceServers: [], timeoutMs: 1000,
    quick: { build: 'abcdef', pairedTimeoutMs: 1000, onSeat: () => {} } }).catch(error => error);
  expect(sig.sent).toEqual([{ t: 'quick', build: 'abcdef', playlist: event }]);
  sig.emit({ t: 'room', code: 'ABCD' });
  expect(await result).toMatchObject({ reason: 'event-unavailable' });
  expect(FakePeerConnection.all).toHaveLength(0);
});
it('rejects an event descriptor for a Standard quick seeker before SDP', async () => {
  const sig = fakeSignaling();
  const result = connectPeer({ role: 'quick', signaling: sig, iceServers: [], timeoutMs: 1000,
    quick: { build: 'abcdef', pairedTimeoutMs: 1000, onSeat: () => {} } }).catch(error => error);
  sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime });
  expect(await result).toMatchObject({ reason: 'event-unavailable' });
  expect(FakePeerConnection.all).toHaveLength(0);
});
it('learns a code room event before the guest begins negotiation', async () => {
  const sig = fakeSignaling(), learned = vi.fn();
  const result = connectPeer({ role: 'guest', code: 'ABCD', signaling: sig, iceServers: [], timeoutMs: 1000, onPlaylist: learned }).catch(error => error);
  sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime });
  expect(learned).toHaveBeenCalledWith(event, serverTime);
  expect(FakePeerConnection.all).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000); await result;
});
it('permits an expired running event snapshot when rejoining its original seat', async () => {
  const sig = fakeSignaling(), learned = vi.fn();
  const result = connectPeer({ role: 'guest', code: 'ABCD', playlist: event, signaling: sig, iceServers: [], timeoutMs: 1000,
    rejoin: { reuse: false, seat: 'mine' }, onPlaylist: learned }).catch(error => error);
  sig.emit({ t: 'joined', code: 'ABCD', role: 'guest', playlist: event, serverTime: event.endsAt + 1000 });
  expect(learned).toHaveBeenCalledWith(event, event.endsAt + 1000);
  expect(FakePeerConnection.all).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1000); await result;
});
