import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createAttempts } from '../../../src/app/online/attempt';
import { createReconnect, type RelinkState } from '../../../src/app/online/reconnect';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';

const PINNED = 'sha-256 PEER';

function link(remoteFingerprint: string): PeerLink & { close: ReturnType<typeof vi.fn> } {
  return {
    channel: {} as never, close: vi.fn(), onClose: () => () => {}, pairType: () => Promise.resolve('host'), remoteFingerprint,
  } as never;
}

function setup(allowTurn = true) {
  const attempts = createAttempts<RelinkState>({ fresh: () => ({ linkState: 'down', pinned: PINNED }), release: () => {} });
  const calls: Array<{ resolve(l: PeerLink): void; reject(e: unknown): void }> = [];
  const connectPeer = vi.fn((_opts: ConnectOptions) => new Promise<PeerLink>((resolve, reject) => { calls.push({ resolve, reject }); }));
  const st = { phase: 'reconnecting', now: 0, deadline: 1_000_000 as number | null };
  const adopt = vi.fn(() => true);
  const linkRestored = vi.fn();
  const mine = { close: vi.fn() };
  const turn: NonNullable<ConnectOptions['turn']> = { ice: [{ urls: 'turn:relay.test', username: 'cached', credential: 'secret' }] };
  const onPlaylist = vi.fn();
  const r = createReconnect<RelinkState>({
    turn, allowTurn, onPlaylist,
    withCertificate: (_g, start) => start([], undefined),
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
  return { attempts, g: attempts.current(), calls, connectPeer, st, adopt, linkRestored, r, turn, onPlaylist };
}

describe('createReconnect', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it.each([true, false])('passes the shared cache, attempt guard and allowTurn=%s to every reconnect', async allowTurn => {
    const { r, g, attempts, calls, connectPeer, turn } = setup(allowTurn);
    void r.reconnect(g);
    const first = connectPeer.mock.calls[0][0];
    expect(first.turn).toBe(turn);
    expect(first.allowTurn).toBe(allowTurn);
    expect(first.isCurrent?.()).toBe(true);
    calls[0]!.reject(new ConnectError('ice-failed'));
    await vi.advanceTimersByTimeAsync(500);
    const retry = connectPeer.mock.calls[1][0];
    expect(retry.turn).toBe(turn);
    expect(retry.allowTurn).toBe(allowTurn);
    expect(retry.isCurrent?.()).toBe(true);
    attempts.supersede();
    expect(first.isCurrent?.()).toBe(false);
    expect(retry.isCurrent?.()).toBe(false);
    calls[1]!.reject(new ConnectError('signaling-closed'));
    await vi.advanceTimersByTimeAsync(0);
  });

  it('ignores playlist metadata delivered by a superseded reconnect', async () => {
    const { r, g, attempts, connectPeer, calls, onPlaylist } = setup();
    const event = weeklyEventAt(1767571200000);
    const reconnecting = r.reconnect(g);
    const options = connectPeer.mock.calls[0][0];
    options.onPlaylist?.(event, event.startsAt + 1000);
    expect(onPlaylist).toHaveBeenCalledOnce();
    expect(onPlaylist).toHaveBeenCalledWith(g, event, event.startsAt + 1000);
    onPlaylist.mockClear();
    attempts.supersede();
    options.onPlaylist?.(event, event.startsAt + 2000);
    expect(onPlaylist).not.toHaveBeenCalled();
    calls[0]!.reject(new ConnectError('signaling-closed'));
    await reconnecting;
  });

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

  it('leaves relinking after the loop ends so a new reconnect starts a new loop', async () => {
    const { r, g, calls, connectPeer, adopt } = setup();
    const p = r.reconnect(g);
    calls[0]!.resolve(link(PINNED));
    await p;
    expect(adopt).toHaveBeenCalledTimes(1);
    expect(g.run(s => s.linkState)).toBe('down');
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    expect(connectPeer).toHaveBeenCalledTimes(2);
  });

  it('leaves relinking when the deadline has passed', async () => {
    const { r, g, st, connectPeer } = setup();
    st.now = 2_000_000;
    await r.reconnect(g);
    expect(connectPeer).not.toHaveBeenCalled();
    expect(g.run(s => s.linkState)).toBe('down');
    st.now = 0;
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(0);
    expect(connectPeer).toHaveBeenCalledTimes(1);
  });

  it('marks the link relinking while the loop runs and down when it ends without a link', async () => {
    const { r, g, calls, st } = setup();
    expect(g.run(s => s.linkState)).toBe('down');
    const p = r.reconnect(g);
    expect(g.run(s => s.linkState)).toBe('relinking');
    st.now = 2_000_000;
    calls[0]!.reject(new ConnectError('ice-failed'));
    await vi.advanceTimersByTimeAsync(500);
    await p;
    expect(g.run(s => s.linkState)).toBe('down');
  });

  it('keeps a link the loop adopted up when the loop ends', async () => {
    const { r, g, calls, adopt } = setup();
    adopt.mockImplementation(() => { g.run(s => { s.linkState = 'up'; }); return true; });
    const p = r.reconnect(g);
    calls[0]!.resolve(link(PINNED));
    await p;
    expect(g.run(s => s.linkState)).toBe('up');
  });

  it('refuses a second reconnect of the attempt while one runs, also in the stretch where the adopted link is up', async () => {
    const { r, g, calls, connectPeer, adopt } = setup();
    let second: Promise<void> | undefined;
    adopt.mockImplementation(() => { g.run(s => { s.linkState = 'up'; }); second = r.reconnect(g); return true; });
    const first = r.reconnect(g);
    await r.reconnect(g);
    expect(connectPeer).toHaveBeenCalledTimes(1);
    calls[0]!.resolve(link(PINNED));
    await first; await second;
    expect(connectPeer).toHaveBeenCalledTimes(1);
    expect(g.run(s => s.linkState)).toBe('up');
  });

  it('a later attempt starts its own loop while an earlier one still runs', async () => {
    const { r, g, attempts, calls, connectPeer } = setup();
    void r.reconnect(g);
    const next = attempts.supersede();
    void r.reconnect(next);
    expect(connectPeer).toHaveBeenCalledTimes(2);
    expect(next.run(s => s.linkState)).toBe('relinking');
    expect(calls).toHaveLength(2);
  });
});
