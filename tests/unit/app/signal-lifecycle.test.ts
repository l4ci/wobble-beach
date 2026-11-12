import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignalLifecycle } from '../../../src/app/online/signal-lifecycle';
import { fakeSignaling, type FakeSignaling } from '../net/fake-webrtc';

function setup(host = true) {
  const st = { host, running: false };
  const sockets: FakeSignaling[] = [];
  const life = createSignalLifecycle({
    connect: () => { const s = fakeSignaling(); sockets.push(s); return s; },
    isHost: () => st.host,
    running: () => st.running,
  });
  /** The server seats the socket in a room. */
  const seat = (s: FakeSignaling) => s.emit({ t: 'room', code: 'ABCD', seat: 'tok' } as never);
  const matches = (s: FakeSignaling) => s.sent.filter(m => m.t === 'match');
  return { st, sockets, life, seat, matches };
}

describe('signal lifecycle', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('announces the match flag once per change, only as a member host', () => {
    const { st, sockets, life, seat, matches } = setup();
    expect(life.open()).toBe(sockets[0]);
    const s = sockets[0]!;
    life.announce();
    expect(matches(s)).toEqual([]);   // outside the room: not a member yet
    seat(s);
    life.announce(); life.announce();
    expect(matches(s)).toEqual([{ t: 'match', running: false }]);
    st.running = true;
    life.announce(); life.announce();
    expect(matches(s)).toEqual([{ t: 'match', running: false }, { t: 'match', running: true }]);
  });

  it('does not announce as a guest', () => {
    const { sockets, life, seat, matches } = setup(false);
    life.open(); seat(sockets[0]!);
    life.announce();
    expect(matches(sockets[0]!)).toEqual([]);
  });

  it('a new socket starts over: the flag is announced again on it', () => {
    const { sockets, life, seat, matches } = setup();
    life.open(); seat(sockets[0]!); life.announce();
    life.close();
    life.open(); seat(sockets[1]!); life.announce();
    expect(matches(sockets[1]!)).toEqual([{ t: 'match', running: false }]);
  });

  it('polls the flag once a second while a socket is open', () => {
    const { st, sockets, life, seat, matches } = setup();
    life.open(); seat(sockets[0]!);
    vi.advanceTimersByTime(1000);
    expect(matches(sockets[0]!)).toHaveLength(1);
    st.running = true;
    vi.advanceTimersByTime(1000);
    expect(matches(sockets[0]!).map(m => m.running)).toEqual([false, true]);
  });

  it('opening twice keeps one poll', () => {
    const { st, sockets, life, seat, matches } = setup();
    life.open(); seat(sockets[0]!);
    life.open(); seat(sockets[1]!);
    st.running = true;
    vi.advanceTimersByTime(1000);
    expect(matches(sockets[1]!)).toHaveLength(1);
  });

  it('close ends the poll and the session', () => {
    const { st, sockets, life, seat, matches } = setup();
    life.open(); seat(sockets[0]!);
    life.close();
    st.running = true;
    vi.advanceTimersByTime(5000);
    expect(matches(sockets[0]!)).toEqual([]);
    expect(sockets[0]!.closeCalled).toBe(true);
    expect(life.session.current()).toBeNull();
    expect(life.session.state).toBe('dead');
  });
});
