import { createFxState } from '../../../src/fx/state';
import { describe, expect, it } from 'vitest';
import type { OnlineConnEvent } from '../../../src/game/online-conn';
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
  it.each(['host', 'guest'] as const)('keeps a private %s connection marked until reset and ordinary entry clears it', role => {
    const { c, conn } = setup();
    const entry = role === 'host' ? { type: 'hosting' as const, privateRoom: true } : { type: 'joining' as const, code: 'ABCD', privateRoom: true };
    conn.apply(entry);
    expect(c).toMatchObject({ privateRoom: true });
    conn.apply({ type: 'reset' });
    expect(c).toMatchObject({ privateRoom: false });
    conn.apply({ type: 'hosting' });
    expect(c).toMatchObject({ privateRoom: false });
  });

  it('refuses a handshake result before connecting', () => {
    const { c, conn } = setup();
    expect(conn.apply({ type: 'found' })).toBe(false);
    expect(c.phase).toBe('idle');
  });

  it('notifies once after the complete change, suppresses no-ops, and unsubscribes', () => {
    const { c, conn } = setup();
    const seen: Array<[string, string | null, string]> = [];
    const unsubscribe = conn.subscribe(() => { seen.push([c.phase, c.role, c.code]); });
    expect(conn.apply({ type: 'joining', code: 'ABCD' })).toBe(true);
    expect(seen).toEqual([['connecting', 'guest', 'ABCD']]);
    expect(conn.apply({ type: 'hosting' })).toBe(false);
    conn.apply({ type: 'acceptLeft', seconds: null }); // no change
    expect(seen).toHaveLength(1);
    unsubscribe();
    conn.apply({ type: 'found' });
    expect(seen).toHaveLength(1);
  });

  it('rejects room, quick-seat, rematch and countdown events outside their flow', () => {
    const { c, conn } = setup();
    const before = structuredClone(c);
    for (const event of [
      { type: 'roomCode', code: 'ABCD' }, { type: 'connecting' },
      { type: 'searching' }, { type: 'seated', role: 'guest', code: 'Q' },
      { type: 'rematchAsked', asked: true }, { type: 'rematchFailed', error: 'no-direct' },
      { type: 'alternatives', on: true }, { type: 'background', on: true }, { type: 'acceptLeft', seconds: 10 },
    ] satisfies OnlineConnEvent[]) {
      expect(conn.apply(event)).toBe(false);
      expect(c).toEqual(before);
    }
  });

  it('hosting: idle → waiting → room code → connecting → found', () => {
    const { c, conn } = setup();
    expect(c.phase).toBe('idle');
    conn.apply({ type: 'hosting' });
    expect([c.phase, c.role, c.code]).toEqual(['waiting', 'host', '']);
    conn.apply({ type: 'roomCode', code: 'ABCD' });
    expect(c.code).toBe('ABCD');
    conn.apply({ type: 'connecting' });
    expect(c.phase).toBe('connecting');
    conn.apply({ type: 'found' });
    expect(c.phase).toBe('found');
    conn.apply({ type: 'pairType', value: 'relay' });
    expect(c.pairType).toBe('relay');
  });

  it('joining: the guest connects with the code at once', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'joining', code: 'WXYZ' });
    expect([c.phase, c.role, c.code]).toEqual(['connecting', 'guest', 'WXYZ']);
  });

  it('quick match: a try clears the last one; the seat sets role and code, a guest connects', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'quick' });
    conn.apply({ type: 'searching' });
    expect([c.quick, c.phase, c.role]).toEqual([true, 'waiting', null]);
    conn.apply({ type: 'seated', role: 'host', code: 'Q1' });
    expect([c.phase, c.role, c.code]).toEqual(['waiting', 'host', 'Q1']);
    conn.apply({ type: 'searching' });
    conn.apply({ type: 'seated', role: 'guest', code: 'Q2' });
    expect([c.phase, c.role, c.code]).toEqual(['connecting', 'guest', 'Q2']);
  });

  it('failure keeps the reason until reset', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'joining', code: 'X' });
    conn.apply({ type: 'failed', error: 'no-direct' });
    expect([c.phase, c.error]).toEqual(['failed', 'no-direct']);
  });

  it('rematch: the ask and its failure', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'joining', code: 'Q' });
    conn.apply({ type: 'found' });
    conn.apply({ type: 'rematchAsked', asked: true });
    expect(c.rematch.mine).toBe(true);
    conn.apply({ type: 'rematchFailed', error: 'no-direct' });
    expect(c.error).toBe('no-direct');
  });

  it('accept countdown, alternatives and background are set one by one', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'quick' }); conn.apply({ type: 'searching' });
    conn.apply({ type: 'alternatives', on: true }); conn.apply({ type: 'background', on: true });
    conn.apply({ type: 'seated', role: 'guest', code: 'Q' }); conn.apply({ type: 'found' });
    conn.apply({ type: 'acceptLeft', seconds: 15 });
    expect([c.alternatives, c.background, c.acceptLeft]).toEqual([true, true, 15]);
    conn.apply({ type: 'acceptLeft', seconds: 14 });
    expect(c.acceptLeft).toBe(14);
  });

  it('ranked search chooses its policy and elapsed-time origin before admission', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'quick', policy: RANKED, since: 5000 });
    expect([c.policy, c.quick, c.searchSince]).toEqual([RANKED, true, 5000]);
    conn.apply({ type: 'searching' });
    expect(conn.apply({ type: 'alternatives', on: true })).toBe(false);
    expect(conn.apply({ type: 'background', on: true })).toBe(false);
    conn.apply({ type: 'seated', role: 'guest', code: 'Q' }); conn.apply({ type: 'found' });
    expect(conn.apply({ type: 'rematchAsked', asked: true })).toBe(false);
  });

  it('a late handshake result cannot revive a failed connection', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'joining', code: 'ABCD' });
    conn.apply({ type: 'failed', error: 'closed' });
    expect(conn.apply({ type: 'found' })).toBe(false);
    expect(conn.apply({ type: 'failed', error: 'other' })).toBe(false);
    expect([c.phase, c.error]).toEqual(['failed', 'closed']);
  });

  it('reset is the one way back to the start', () => {
    const { c, conn } = setup();
    conn.apply({ type: 'quick' }); conn.apply({ type: 'searching' });
    conn.apply({ type: 'alternatives', on: true }); conn.apply({ type: 'background', on: true });
    conn.apply({ type: 'seated', role: 'guest', code: 'Q' }); conn.apply({ type: 'found' });
    conn.apply({ type: 'acceptLeft', seconds: 9 }); conn.apply({ type: 'rematchAsked', asked: true });
    conn.apply({ type: 'turnUnavailable', reason: 'address' }); conn.apply({ type: 'pairType', value: 'relay' });
    conn.apply({ type: 'failed', error: 'no-direct' });
    expect(c).toMatchObject({ quick: true, background: true, alternatives: true, acceptLeft: 9, rematch: { mine: true }, turnUnavailable: 'address', pairType: 'relay' });
    let changes = 0;
    conn.subscribe(() => { changes++; expect(c.phase).toBe('idle'); expect(c.error).toBeNull(); });
    conn.apply({ type: 'reset' });
    expect(changes).toBe(1);
    expect(c).toEqual({ phase: 'idle', role: null, code: '', privateRoom: false, arriving: false, error: null, turnUnavailable: null, pairType: null, rematch: { mine: false }, quick: false, alternatives: false, background: false, acceptLeft: null, policy: UNRATED, rankedMode: null, otherWaits: false, searchSince: 0, hostAway: false });
  });
});
