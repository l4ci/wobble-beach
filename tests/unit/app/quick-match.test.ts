import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQuickMatch, QUICK_HANDSHAKE_MS, QUICK_TRIES, QuickUnanswered } from '../../../src/app/online/quick-match';
import { QUICK_ACCEPT_MS, QUICK_ALTERNATIVES_MS } from '../../../src/config/net';
import { createAttempts, type Attempt } from '../../../src/app/online/attempt';
import { ConnectError } from '../../../src/net/webrtc';

function setup() {
  const attempts = createAttempts();
  const st = { acceptLeft: null as number | null, alternatives: false, background: true, changed: 0 };
  const fails: Array<[Attempt, unknown]> = [];
  const q = createQuickMatch({
    fail: (g, e) => { fails.push([g, e]); },
    changed: () => { st.changed++; },
    view: {
      acceptLeft: () => st.acceptLeft, setAcceptLeft: n => { st.acceptLeft = n; },
      setAlternatives: on => { st.alternatives = on; }, setBackground: on => { st.background = on; },
    },
  });
  const a = attempts.current();
  return { st, fails, q, a, attempts };
}

describe('quick match state', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('allows QUICK_TRIES pairings, then no retry', () => {
    const { q } = setup();
    q.startSearch();
    for (let i = 0; i < QUICK_TRIES; i++) { expect(q.canRetry()).toBe(true); q.countTry(); }
    expect(q.canRetry()).toBe(false);
    q.stopSearch(); expect(q.searching).toBe(false);
  });

  it('switches the alternatives on after the delay and off on clear', () => {
    const { st, q } = setup();
    q.startSearch();
    vi.advanceTimersByTime(QUICK_ALTERNATIVES_MS);
    expect(st.alternatives).toBe(true); expect(st.changed).toBe(1);
    q.clearAlternatives();
    expect(st.alternatives).toBe(false); expect(st.background).toBe(false);
  });

  it('counts the accept window down and fails it as unanswered', () => {
    const { st, fails, q, a } = setup();
    q.armAccept(a);
    expect(st.acceptLeft).toBe(Math.ceil(QUICK_ACCEPT_MS / 1000));
    vi.advanceTimersByTime(QUICK_ACCEPT_MS);
    expect(st.acceptLeft).toBe(0);
    expect(fails).toHaveLength(1);
    expect(fails[0]![1]).toBeInstanceOf(QuickUnanswered);
  });

  it('ignores a superseded attempt in the countdown', () => {
    const { fails, q, a, attempts } = setup();
    q.armAccept(a);
    attempts.supersede();
    vi.advanceTimersByTime(QUICK_ACCEPT_MS);
    expect(fails).toEqual([]);
  });

  it('the watchdog fails with a timeout, and clearing stops it and the countdown', () => {
    const { st, fails, q, a } = setup();
    q.armWatchdog(a);
    vi.advanceTimersByTime(QUICK_HANDSHAKE_MS);
    expect(fails[0]![1]).toBeInstanceOf(ConnectError);
    q.armAccept(a); q.armWatchdog(a); q.clearWatchdog();
    expect(st.acceptLeft).toBeNull();
    vi.advanceTimersByTime(QUICK_HANDSHAKE_MS * 2);
    expect(fails).toHaveLength(1);
  });

  it('keeps both sides yes until cleared', () => {
    const { q } = setup();
    q.acceptSelf(); q.acceptPeer();
    expect([q.selfAccepted, q.peerAccepted]).toEqual([true, true]);
    q.clearAccepts();
    expect([q.selfAccepted, q.peerAccepted]).toEqual([false, false]);
  });
});
