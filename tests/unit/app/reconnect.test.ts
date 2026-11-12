import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAttempts } from '../../../src/app/online/attempt';
import { createReconnect, type RelinkState } from '../../../src/app/online/reconnect';
import { ConnectError, type PeerLink } from '../../../src/net/webrtc';

const PINNED = 'sha-256 PEER';

function link(remoteFingerprint: string): PeerLink & { close: ReturnType<typeof vi.fn> } {
  return {
    channel: {} as never, close: vi.fn(), onClose: () => () => {}, pairType: () => Promise.resolve('host'), remoteFingerprint,
  } as never;
}

function setup() {
  const attempts = createAttempts<RelinkState>({ fresh: () => ({ relinking: false, pinned: PINNED }), release: () => {} });
  const calls: Array<{ resolve(l: PeerLink): void; reject(e: unknown): void }> = [];
  const connectPeer = vi.fn(() => new Promise<PeerLink>((resolve, reject) => { calls.push({ resolve, reject }); }));
  const st = { phase: 'reconnecting', now: 0, deadline: 1_000_000 as number | null };
  const adopt = vi.fn(() => true);
  const linkRestored = vi.fn();
  const mine = { close: vi.fn() };
  const r = createReconnect<RelinkState>({
    withIce: (_g, start) => start([], 'fallback', undefined),
    connectPeer: connectPeer as never,
    signal: {
      session: { state: 'member', current: () => mine, heardReady: false, seat: null } as never,
      open: vi.fn(() => mine) as never, close: vi.fn(), announce: vi.fn(),
    },
    conn: () => ({ role: 'guest', code: 'ABCD' }),
    match: {
      checkDeadlines: () => {}, reconnectDeadline: () => st.deadline, holdsResult: () => false, linkRestored,
    },
    phase: () => st.phase,
    reconnectSince: () => null,
    adopt, changed: vi.fn(), now: () => st.now,
  });
  return { attempts, g: attempts.current(), calls, connectPeer, st, adopt, linkRestored, r };
}

describe('createReconnect', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('returns without a second loop while one runs', async () => {
    const { r, g, connectPeer } = setup();
    void r.reconnect(g);
    void r.reconnect(g);   // a second loop would call connectPeer again at once
    await vi.advanceTimersByTimeAsync(0);
    expect(connectPeer).toHaveBeenCalledTimes(1);
  });

  it('closes a link with a foreign fingerprint and retries; adopts the pinned peer', async () => {
    const { r, g, calls, connectPeer, adopt, linkRestored } = setup();
    const p = r.reconnect(g);
    const foreign = link('sha-256 STRANGER');
    calls[0]!.resolve(foreign);
    await vi.advanceTimersByTimeAsync(0);
    expect(foreign.close).toHaveBeenCalledTimes(1);
    expect(adopt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(499);
    expect(connectPeer).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(connectPeer).toHaveBeenCalledTimes(2);
    const good = link(PINNED);
    calls[1]!.resolve(good);
    await p;
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(linkRestored).toHaveBeenCalledTimes(1);
    expect(good.close).not.toHaveBeenCalled();
  });

  it('doubles the pause after full from 500 ms and caps it at 4000 ms', async () => {
    const { r, g, calls, connectPeer } = setup();
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    let n = 1;
    for (const pause of [500, 1000, 2000, 4000, 4000]) {
      expect(connectPeer).toHaveBeenCalledTimes(n);
      calls[n - 1]!.reject(new ConnectError('full'));
      await vi.advanceTimersByTimeAsync(pause - 1);
      expect(connectPeer).toHaveBeenCalledTimes(n);
      await vi.advanceTimersByTimeAsync(1);
      n++;
      expect(connectPeer).toHaveBeenCalledTimes(n);
    }
  });

  it('does not adopt a link that arrives after the attempt was superseded', async () => {
    const { r, g, attempts, calls, connectPeer, adopt, linkRestored } = setup();
    const p = r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    attempts.supersede();
    const l = link(PINNED);
    calls[0]!.resolve(l);
    await p;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(l.close).toHaveBeenCalledTimes(1);
    expect(adopt).not.toHaveBeenCalled();
    expect(linkRestored).not.toHaveBeenCalled();
    expect(connectPeer).toHaveBeenCalledTimes(1);
  });

  it('resets relinking after the loop ends so a new reconnect starts a new loop', async () => {
    const { r, g, calls, connectPeer, adopt } = setup();
    const p = r.reconnect(g);
    calls[0]!.resolve(link(PINNED));
    await p;
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(g.run(s => s.relinking)).toBe(false);
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    expect(connectPeer).toHaveBeenCalledTimes(2);
  });

  it('resets relinking when the deadline has passed', async () => {
    const { r, g, st, connectPeer } = setup();
    st.now = 2_000_000;
    await r.reconnect(g);
    expect(connectPeer).not.toHaveBeenCalled();
    expect(g.run(s => s.relinking)).toBe(false);
    st.now = 0;
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    expect(connectPeer).toHaveBeenCalledTimes(1);
  });
});
