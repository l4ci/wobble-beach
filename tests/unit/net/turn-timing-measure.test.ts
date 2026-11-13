import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectPeer } from '../../../src/net/webrtc';
import { FakePeerConnection, fakeSignaling } from './fake-webrtc';

const base = [{ urls: 'stun:example.test' }];
const createdAt: number[] = [];
class TimedPeerConnection extends FakePeerConnection {
  constructor(config?: unknown) { super(config); createdAt.push(Date.now()); }
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(1_000_000); createdAt.length = 0; FakePeerConnection.all = [];
  vi.stubGlobal('RTCPeerConnection', TimedPeerConnection);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function start(seconds: number, timeoutMs = 15000) {
  const sig = fakeSignaling();
  const turn = { ice: [{ urls: 'turn:localhost:20101', username: `${Math.floor(Date.now() / 1000) + seconds}:measurement`, credential: 'local-only' }] };
  const started = Date.now();
  let rejectedAt: number | null = null;
  const result = connectPeer({ role: 'guest', code: 'ABCD', signaling: sig, iceServers: base, timeoutMs,
    keepSignaling: true, rejoin: { reuse: true }, turn }).catch((e: unknown) => {
    rejectedAt = Date.now() - started;
    return e;
  });
  return { sig, turn, result, rejectedAt: () => rejectedAt, started };
}
function installedTurn(): boolean {
  const config = FakePeerConnection.all[0]?.config as { iceServers?: Array<{ urls: string | string[] }> } | undefined;
  return config?.iceServers?.some(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(url => /^turns?:/.test(url))) ?? false;
}
function emit(value: Record<string, unknown>): void { process.stdout.write(`TURN_TIMING_MEASURE ${JSON.stringify(value)}\n`); }

describe('measured TURN refresh thresholds and deadlines', () => {
  it.each([600, 599])('measures cached credentials with %i seconds remaining', async seconds => {
    const t = start(seconds);
    const requests = t.sig.sent.filter(m => m.t === 'turn');
    const rtcBeforeReply = FakePeerConnection.all.length;
    if (requests.length) {
      await vi.advanceTimersByTimeAsync(37);
      t.sig.emit({ t: 'turn', request: requests[0].request, ice: t.turn.ice });
    }
    const firstRtcMs = createdAt[0] === undefined ? null : createdAt[0] - t.started;
    emit({ case: `cached${seconds}`, remainingSeconds: seconds, turnRequests: requests.length,
      rtcBeforeReply, turnInstalled: installedTurn(), firstRtcMs });
    expect(firstRtcMs).not.toBeNull();
    t.sig.end(); await t.result;
  });

  it('measures the no-reply fallback wait', async () => {
    const t = start(1);
    await vi.advanceTimersByTimeAsync(1999);
    const rtcAt1999Ms = FakePeerConnection.all.length;
    await vi.advanceTimersByTimeAsync(1);
    const firstRtcMs = createdAt[0] === undefined ? null : createdAt[0] - t.started;
    emit({ case: 'noReply', turnRequests: t.sig.sent.filter(m => m.t === 'turn').length,
      rtcAt1999Ms, firstRtcMs, turnInstalled: installedTurn() });
    expect(firstRtcMs).not.toBeNull();
    t.sig.end(); await t.result;
  });

  it('measures the shorter one-second attempt budget', async () => {
    const t = start(1, 1000);
    await vi.advanceTimersByTimeAsync(999);
    const settledAt999Ms = t.rejectedAt() !== null;
    await vi.advanceTimersByTimeAsync(1);
    const failure = await t.result;
    emit({ case: 'budget1000', timeoutBudgetMs: 1000, settledAt999Ms, rejectedAtMs: t.rejectedAt(),
      rtcAtDeadline: FakePeerConnection.all.length, turnRequests: t.sig.sent.filter(m => m.t === 'turn').length });
    expect(failure).toMatchObject({ reason: 'timeout' });
    expect(t.rejectedAt()).toBe(1000);
  });
});
