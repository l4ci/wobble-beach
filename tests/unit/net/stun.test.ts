import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPeer, type ConnectCommon } from '../../../src/net/webrtc';
import { parseServerMsg } from '../../../packages/shared/src/protocol/signal';
import { FakePeerConnection, fakeSignaling } from './fake-webrtc';

const urls = ['stun:beach.test:3478'];
const relay = [{ urls: 'turn:beach.test:3478', username: '9999999999:id', credential: 'secret' }];
beforeEach(() => { vi.useFakeTimers(); FakePeerConnection.all = []; vi.stubGlobal('RTCPeerConnection', FakePeerConnection); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A guest on a socket whose server names `named` first, joined and paired; `answer` is what it says to the relay request. */
function pair(named: string[] | null, answer: object, extra: Partial<ConnectCommon> = {}) {
  const sig = fakeSignaling(), onTurnUnavailable = vi.fn();
  const result = connectPeer({ role: 'guest', code: 'ABCD', signaling: sig, iceServers: [], turn: {}, timeoutMs: 15_000, onTurnUnavailable, ...extra }).catch((e: unknown) => e);
  if (named) sig.emit({ t: 'stun', urls: named });
  sig.emit({ t: 'joined', code: 'ABCD', role: 'guest' });
  const request = sig.sent.find(m => m.t === 'turn');
  if (request?.t === 'turn') sig.emit({ t: 'turn', request: request.request, ...answer });
  return { result, onTurnUnavailable, used: () => (FakePeerConnection.all[0]?.config as RTCConfiguration | undefined)?.iceServers };
}

describe('the STUN server the game server names (#2935)', () => {
  it('stands beside the relay', () => {
    expect(pair(urls, { ice: relay }).used()).toEqual([{ urls }, ...relay]);
  });

  it.each(['global', 'address'] as const)('stays in use when the relay is refused (%s)', reason => {
    const p = pair(urls, { turnUnavailable: reason });
    expect(p.used()).toEqual([{ urls }]);
    expect(p.onTurnUnavailable.mock.calls).toEqual([[reason]]);
  });

  it('serves a client that takes no relay', () => {
    expect(pair(urls, {}, { allowTurn: false }).used()).toEqual([{ urls }]);
  });

  it('replaces the list the caller knew from an earlier socket', () => {
    expect(pair(urls, {}, { iceServers: [{ urls: ['stun:old.test'] }] }).used()).toEqual([{ urls }]);
  });

  it('is not needed: without one the direct attempt still starts and ends like any other', async () => {
    const p = pair(null, {});
    expect(p.used()).toEqual([]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await p.result).toMatchObject({ reason: 'timeout', diagnostics: { servers: { stun: 0, turn: 0 } } });
  });

  it('is counted in the report of a failure', async () => {
    const p = pair(urls, {});
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await p.result).toMatchObject({ reason: 'timeout', diagnostics: { servers: { stun: 1, turn: 0 } } });
  });

  it('is read only as a short list of STUN addresses', () => {
    const read = (value: unknown) => parseServerMsg(JSON.stringify({ t: 'stun', urls: value }));
    expect(read(urls)).toEqual({ t: 'stun', urls });
    for (const bad of [undefined, 'stun:beach.test', [], ['turn:beach.test'], ['https://beach.test'], [`stun:${'a'.repeat(130)}`], Array(5).fill(urls[0])]) expect(read(bad)).toBeNull();
  });
});
