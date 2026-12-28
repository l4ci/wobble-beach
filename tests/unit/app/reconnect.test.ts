import type { Signaling } from '../../../src/net/signaling';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { weeklyEventAt } from '@wobble/shared/protocol';
import { createAttempts } from '../../../src/app/online/attempt';
import { createReconnect, type RelinkState } from '../../../src/app/online/reconnect';
import { ConnectError, type ConnectOptions, type PeerLink } from '../../../src/net/webrtc';

const PINNED = 'sha-256 PEER';

function link(remoteFingerprint: string): PeerLink & { close: ReturnType<typeof vi.fn> } {
  return {
    channel: { send: vi.fn() } as never, close: vi.fn(), onClose: () => () => {}, pairType: () => Promise.resolve('host'), onWeak: () => () => {}, path: async () => ({ kind: 'lan' as const, transport: 'udp' as const }), heard: Promise.resolve(), silentMs: () => 0, remoteFingerprint,
  } as never;
}

function setup(allowTurn = true) {
  const attempts = createAttempts<RelinkState>({ fresh: () => ({ linkState: 'down', pinned: PINNED }), release: () => {} });
  const calls: Array<{ resolve(l: PeerLink): void; reject(e: unknown): void }> = [];
  const connectPeer = vi.fn((_opts: ConnectOptions) => new Promise<PeerLink>((resolve, reject) => { calls.push({ resolve, reject }); }));
  const st = { phase: 'reconnecting', now: 0, deadline: 1_000_000 as number | null };
  const adopt = vi.fn(() => true);
  const linkRestored = vi.fn();
  const linkLost = vi.fn(() => { st.phase = 'reconnecting'; });
  const heard = new Set<() => void>();
  const mine = { close: vi.fn(), send: vi.fn(), onMessage: (cb: () => void) => { heard.add(cb); return () => { heard.delete(cb); }; } };
  const cancelTrial = vi.fn(), renew = vi.fn((_old: Signaling, _on: { replaced(): void; failed(): void }) => cancelTrial);
  const signalClose = vi.fn(), turnUnavailable = vi.fn();
  const turn: NonNullable<ConnectOptions['turn']> = { ice: [{ urls: 'turn:relay.test', username: 'cached', credential: 'secret' }] };
  const onPlaylist = vi.fn();
  const r = createReconnect<RelinkState>({
    turn, allowTurn, onPlaylist,
    linkNeeded: () => st.phase !== 'ended', onTurnUnavailable: turnUnavailable,
    withCertificate: (_g, start) => start([], undefined),
    connectPeer: connectPeer as never,
    signal: {
      session: { state: 'member', current: () => mine, heardReady: false, seat: null } as never,
      open: vi.fn(() => mine) as never, close: signalClose, renew, announce: vi.fn(),
    },
    conn: () => ({ role: 'guest', code: 'ABCD' }),
    match: {
      checkDeadlines: () => {}, reconnectDeadline: () => st.deadline, holdsResult: () => false, linkLost, linkRestored,
    },
    phase: () => st.phase,
    reconnectSince: () => null,
    adopt, changed: vi.fn(), now: () => st.now,
  });
  return { attempts, g: attempts.current(), calls, connectPeer, st, adopt, linkLost, linkRestored, r, turn, onPlaylist, signalClose, renew, cancelTrial, turnUnavailable, mine, hear: () => { for (const cb of [...heard]) cb(); } };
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

  describe('prepare: another link beside the one in use (#2931)', () => {
    function playing() { const t = setup(); t.st.phase = 'playing'; t.g.run(s => { s.linkState = 'up'; }); return t; }

    it('leaves the match on the old link until the new one is open, then changes over', async () => {
      const { r, g, calls, linkLost, adopt, linkRestored } = playing();
      const p = r.prepare(g);
      await vi.advanceTimersByTimeAsync(1000);
      expect(g.run(s => s.linkState)).toBe('up');
      expect(linkLost).not.toHaveBeenCalled();
      calls[0]!.resolve(link(PINNED));
      await p;
      expect([linkLost, adopt, linkRestored].map(f => f.mock.calls.length)).toEqual([1, 1, 1]);
      expect(linkLost.mock.invocationCallOrder[0]).toBeLessThan(adopt.mock.invocationCallOrder[0]!);
    });

    it('ends the try when the old link recovers, and drops a new link that opened at that moment', async () => {
      const { r, g, calls, connectPeer, linkLost, adopt } = playing();
      const p = r.prepare(g);
      r.recovered(g);
      expect(connectPeer.mock.calls[0]![0].abort?.aborted).toBe(true);
      const late = link(PINNED);
      calls[0]!.resolve(late);
      await p;
      expect(late.close).toHaveBeenCalledTimes(1);
      expect([linkLost, adopt].map(f => f.mock.calls.length)).toEqual([0, 0]);
      expect(connectPeer).toHaveBeenCalledTimes(1);
    });

    /** A link that is open here and has not carried anything yet. */
    function quiet() {
      let hear = (): void => {}, end = (): void => {};
      const send = vi.fn(), l = { ...link(PINNED), channel: { send }, heard: new Promise<void>(r => { hear = r; }), onClose: (cb: () => void) => { end = cb; return () => {}; } } as never as ReturnType<typeof link>;
      return { l, send, hear: () => hear(), end: () => end() };
    }

    it('keeps the old link until the new one has carried a message, also when play goes on meanwhile (#2970)', async () => {
      const { r, g, calls, adopt, linkLost, connectPeer } = playing(), { l, send, hear } = quiet();
      const p = r.prepare(g);
      calls[0]!.resolve(l);
      await vi.advanceTimersByTimeAsync(2000);
      expect(send.mock.calls).toEqual([[{ t: 'netPing', n: 0 }]]);
      r.recovered(g);   // too late: the other side may have changed over already
      expect([linkLost, adopt, l.close].map(f => f.mock.calls.length)).toEqual([0, 0, 0]);
      hear();
      await p;
      expect([linkLost, adopt].map(f => f.mock.calls.length)).toEqual([1, 1]);
      expect(connectPeer).toHaveBeenCalledTimes(1);
    });

    it.each([[true, 1], [false, 2]])('stays on the old link when the new one ends without a message (play went on: %s)', async (wentOn, tries) => {
      const { r, g, calls, adopt, linkLost, connectPeer } = playing(), { l, end } = quiet();
      void r.prepare(g);
      calls[0]!.resolve(l);
      await vi.advanceTimersByTimeAsync(100);
      if (wentOn) r.recovered(g);
      end();
      await vi.advanceTimersByTimeAsync(600);
      expect([linkLost, adopt, l.close].map(f => f.mock.calls.length)).toEqual([0, 0, 1]);
      expect(connectPeer).toHaveBeenCalledTimes(tries);
      expect(g.run(s => s.linkState)).toBe('up');
    });

    it('takes the open link at once when the old one ends', async () => {
      const { r, g, st, calls, adopt } = playing(), { l } = quiet();
      const p = r.prepare(g);
      calls[0]!.resolve(l);
      await vi.advanceTimersByTimeAsync(100);
      st.phase = 'reconnecting';
      await r.reconnect(g);
      await p;
      expect(adopt).toHaveBeenCalledTimes(1);
    });

    it('closes an open link that never carried anything once the session is over', async () => {
      const { r, g, attempts, calls, adopt } = playing(), { l } = quiet();
      const p = r.prepare(g);
      calls[0]!.resolve(l);
      await vi.advanceTimersByTimeAsync(100);
      attempts.supersede();
      await vi.advanceTimersByTimeAsync(600);
      await p;
      expect(l.close).toHaveBeenCalledTimes(1);
      expect(adopt).not.toHaveBeenCalled();
    });

    it('goes on with the same try when the old link ends first, and ignores its late recovery', async () => {
      const { r, g, st, calls, connectPeer, linkLost, adopt } = playing();
      const p = r.prepare(g);
      st.phase = 'reconnecting';
      await r.reconnect(g);
      r.recovered(g);
      expect(connectPeer).toHaveBeenCalledTimes(1);
      calls[0]!.resolve(link(PINNED));
      await p;
      expect([linkLost, adopt].map(f => f.mock.calls.length)).toEqual([0, 1]);
    });

    it('starts a new loop for a loss right after a recovery', async () => {
      const { r, g, st, calls, connectPeer, adopt } = playing();
      void r.prepare(g);
      r.recovered(g);
      st.phase = 'reconnecting';
      const p = r.reconnect(g);
      expect(connectPeer).toHaveBeenCalledTimes(2);
      calls[0]!.reject(new ConnectError('signaling-closed'));
      calls[1]!.resolve(link(PINNED));
      await p;
      expect(adopt).toHaveBeenCalledTimes(1);
    });

    it.each([[false, 2], [true, 3]])('asks before each connection of a search with a budget (another reason to look came up: %s)', async (lifted, connections) => {
      const { r, g, calls, connectPeer, linkLost } = playing();
      let left = 2;
      void r.prepare(g, () => left-- > 0);
      calls[0]!.reject(new ConnectError('ice-failed'));
      await vi.advanceTimersByTimeAsync(500);
      if (lifted) void r.prepare(g);
      calls[1]!.reject(new ConnectError('ice-failed'));
      await vi.advanceTimersByTimeAsync(500);
      expect(connectPeer).toHaveBeenCalledTimes(connections);
      expect(linkLost).not.toHaveBeenCalled();
    });

    it('stops after 15 s without a new link and leaves the match alone', async () => {
      const { r, g, st, calls, connectPeer, linkLost } = playing();
      const p = r.prepare(g);
      expect(connectPeer.mock.calls[0]![0].timeoutMs).toBe(15_000);
      st.now = 15_000;
      calls[0]!.reject(new ConnectError('timeout'));
      await vi.advanceTimersByTimeAsync(500);
      await p;
      expect(connectPeer).toHaveBeenCalledTimes(1);
      expect(linkLost).not.toHaveBeenCalled();
      expect(g.run(s => s.linkState)).toBe('up');
    });

    it('tells the player about a refused relay only once the match counts the link as lost', () => {
      const { r, g, st, connectPeer, turnUnavailable } = playing();
      void r.prepare(g);
      const { onTurnUnavailable } = connectPeer.mock.calls[0]![0];
      onTurnUnavailable?.('address');
      expect(turnUnavailable).not.toHaveBeenCalled();
      st.phase = 'reconnecting';
      onTurnUnavailable?.('address');
      expect(turnUnavailable).toHaveBeenCalledTimes(1);
    });
  });

  it.each([[true, 0], [false, 1]])('asks the server on the open socket and tries a new one beside it after 3 s of silence (heard: %s)', async (heardOne, tries) => {
    const { r, g, connectPeer, signalClose, renew, mine, hear } = setup();
    void r.reconnect(g);
    expect(mine.send.mock.calls).toEqual([[{ t: 'event-info' }]]);
    if (heardOne) hear();
    await vi.advanceTimersByTimeAsync(2999);
    expect(renew).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(renew).toHaveBeenCalledTimes(tries);
    expect(signalClose).not.toHaveBeenCalled();
    const { abort } = connectPeer.mock.calls[0]![0];
    expect(abort?.aborted).toBe(false);   // the old socket stays in use until the new one opens
    renew.mock.calls[0]?.[1].replaced();
    expect(abort?.aborted).toBe(!heardOne);
  });

  it('starts the next trial 3 s after the last one failed, never beside it, and drops it when the old socket answers', async () => {
    const { r, g, renew, cancelTrial, hear, mine } = setup();
    void r.reconnect(g);
    await vi.advanceTimersByTimeAsync(9000);
    expect(renew).toHaveBeenCalledTimes(1);   // still on its way
    expect(renew.mock.calls[0]![0]).toBe(mine);
    renew.mock.calls[0]![1].failed();
    await vi.advanceTimersByTimeAsync(2999);
    expect(renew).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(renew).toHaveBeenCalledTimes(2);
    expect(cancelTrial).not.toHaveBeenCalled();
    hear();
    expect(cancelTrial).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(renew).toHaveBeenCalledTimes(2);
  });
});
