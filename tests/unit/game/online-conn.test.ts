import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import { onlineMatch } from '../../../src/game/online-match';
import { createAppState } from '../../../src/game/state';
import { seededRng } from '../../../src/sim/rng';
import { RANKED, UNRATED } from '../../../src/config/match-policy';

/** `OnlineMatch.conn` is the only writer of `S.online.conn`: each step moves the way to the other side. */
function setup() {
  const app = createAppState({ createFxState, rng: seededRng(1) });
  return { c: app.session.online.conn, conn: onlineMatch(app).conn };
}

describe('OnlineMatch.conn', () => {
  it('hosting: idle → waiting → room code → connecting → found', () => {
    const { c, conn } = setup();
    expect(c.phase).toBe('idle');
    conn.hosting();
    expect([c.phase, c.role, c.code]).toEqual(['waiting', 'host', '']);
    conn.roomCode('ABCD');
    expect(c.code).toBe('ABCD');
    conn.connecting();
    expect(c.phase).toBe('connecting');
    conn.found();
    expect(c.phase).toBe('found');
    conn.pairType('relay');
    expect(c.pairType).toBe('relay');
  });

  it('joining: the guest connects with the code at once', () => {
    const { c, conn } = setup();
    conn.joining('WXYZ');
    expect([c.phase, c.role, c.code]).toEqual(['connecting', 'guest', 'WXYZ']);
  });

  it('quick match: a try clears the last one; the seat sets role and code, a guest connects', () => {
    const { c, conn } = setup();
    conn.quick();
    conn.searching();
    expect([c.quick, c.phase, c.role]).toEqual([true, 'waiting', null]);
    conn.seated('host', 'Q1');
    expect([c.phase, c.role, c.code]).toEqual(['waiting', 'host', 'Q1']);
    conn.searching();
    conn.seated('guest', 'Q2');
    expect([c.phase, c.role, c.code]).toEqual(['connecting', 'guest', 'Q2']);
  });

  it('failure keeps the reason until reset', () => {
    const { c, conn } = setup();
    conn.joining('X');
    conn.failed('no-direct');
    expect([c.phase, c.error]).toEqual(['failed', 'no-direct']);
  });

  it('rematch: the ask and its failure', () => {
    const { c, conn } = setup();
    conn.rematchAsked(true);
    expect(c.rematch.mine).toBe(true);
    conn.rematchFailed('no-direct');
    expect(c.error).toBe('no-direct');
  });

  it('accept countdown, alternatives and background are set one by one', () => {
    const { c, conn } = setup();
    conn.alternatives(true); conn.background(true); conn.acceptLeft(15);
    expect([c.alternatives, c.background, c.acceptLeft]).toEqual([true, true, 15]);
    conn.acceptLeft(14);
    expect(c.acceptLeft).toBe(14);
  });

  it('reset is the one way back to the start', () => {
    const { c, conn } = setup();
    conn.quick(); conn.seated('guest', 'Q'); conn.pairType('host'); conn.failed('no-direct');
    conn.turnUnavailable(); conn.rematchAsked(true); conn.alternatives(true); conn.background(true); conn.acceptLeft(9); conn.quick(RANKED, 5000);
    expect([c.policy, c.quick, c.searchSince]).toEqual([RANKED, true, 5000]);
    conn.reset();
    expect(c).toEqual({ phase: 'idle', role: null, code: '', error: null, turnUnavailable: false, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, searchSince: 0 });
  });
});
