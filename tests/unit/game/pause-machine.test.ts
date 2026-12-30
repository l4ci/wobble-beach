import { describe, expect, it } from 'vitest';
import { PAUSE_ABANDON_MS, PAUSE_BUDGET_MS, SCORELESS_ABANDON_MS } from '../../../src/config/net';
import { currentAccounts, initPause, PAUSE_SEQ_WINDOW, pauseStep, pauseView, type PauseEffect, type PauseEvent, type PauseEnv, type PauseState } from '../../../src/game/pause-machine';
import type { PauseWire } from '../../../src/net/protocol';
import type { Side } from '../../../src/sim/types';

const MATCH = 7;
const env = (now: number, hasPoint = false): PauseEnv => ({ now, hasPoint });
const sent = (fx: PauseEffect[]): PauseWire[] => fx.flatMap(e => e.k === 'send' ? [e.msg] : []);
const kinds = (fx: PauseEffect[]): string[] => fx.map(e => e.k === 'send' ? e.msg.t : e.k);
/** Runs events in order on one state and returns the final state with all effects. */
function run(state: PauseState, steps: [PauseEvent, PauseEnv][]): { state: PauseState; effects: PauseEffect[] } {
  const effects: PauseEffect[] = [];
  for (const [event, e] of steps) { const next = pauseStep(state, event, e); state = next.state; effects.push(...next.effects); }
  return { state, effects };
}
const host = (now = 0): PauseState => initPause(0, MATCH, now);
const guest = (now = 0): PauseState => initPause(1, MATCH, now);
const recv = (msg: PauseWire): PauseEvent => ({ type: 'receive', msg });

describe('pause machine: purity', () => {
  it('returns a new state and leaves the input untouched', () => {
    const before = host();
    const snapshot = structuredClone({ ...before, waiting: [...before.waiting], unconfirmed: [...before.unconfirmed] });
    const { state } = pauseStep(before, { type: 'change', reason: 'menu' }, env(10));
    expect(state).not.toBe(before);
    expect({ ...before, waiting: [...before.waiting], unconfirmed: [...before.unconfirmed] }).toEqual(snapshot);
    expect(state.accounts[0]!.reason).toBe('menu');
  });
  it('gives the same result for the same input', () => {
    const a = pauseStep(host(), { type: 'change', reason: 'menu' }, env(5));
    const b = pauseStep(host(), { type: 'change', reason: 'menu' }, env(5));
    expect(b).toEqual(a);
  });
});

describe('pause machine: host', () => {
  it('a local pause starts a new epoch, notifies and sends a snapshot', () => {
    const { state, effects } = pauseStep(host(), { type: 'change', reason: 'menu' }, env(100));
    expect(state).toMatchObject({ rev: 1, seq: 1, agreed: -1, desired: 'menu' });
    expect(kinds(effects)).toEqual(['changed', 'pause-state']);
    expect(effects[0]).toEqual({ k: 'changed', reasons: ['menu', null] });
  });
  it('ignores a repeated reason and a change while locked', () => {
    const paused = pauseStep(host(), { type: 'change', reason: 'menu' }, env(0)).state;
    expect(pauseStep(paused, { type: 'change', reason: 'menu' }, env(1)).effects).toEqual([]);
    const locked = { ...paused, pending: { id: 1, winner: 0 as Side, reason: 'forfeit' as const } };
    expect(pauseStep(locked, { type: 'change', reason: null }, env(1)).effects).toEqual([]);
  });
  it('accepts the guest intents in order and parks a gap', () => {
    const intent = (seq: number, reason: 'menu' | null): PauseWire => ({ t: 'pause-intent', match: MATCH, seq, reason, point: false });
    const gap = pauseStep(host(), recv(intent(2, null)), env(0));
    expect(gap.effects).toEqual([]);
    expect(gap.state.waiting.size).toBe(1);
    const filled = run(gap.state, [[recv(intent(1, 'menu')), env(1)]]);
    expect(filled.state.remoteSeq).toBe(2);
    expect(filled.state.waiting.size).toBe(0);
    expect(filled.effects.filter(e => e.k === 'changed')).toHaveLength(2);
    expect(pauseView.held(filled.state)).toBe(false);
  });
  it('clear order of pause messages: host', () => {
    const intent = (seq: number): PauseEvent => recv({ t: 'pause-intent', match: MATCH, seq, reason: seq % 2 ? 'menu' : null, point: false });
    let s = host();
    for (let seq = 300; seq > 1; seq--) s = pauseStep(s, intent(seq), env(0)).state;
    expect(s.waiting.size).toBe(PAUSE_SEQ_WINDOW - 1);
    s = pauseStep(s, intent(1), env(1)).state;
    expect(s).toMatchObject({ remoteSeq: PAUSE_SEQ_WINDOW });
    expect(s.waiting.size).toBe(0);
    for (let seq = PAUSE_SEQ_WINDOW + 1; seq <= 300; seq++) s = pauseStep(s, intent(seq), env(2)).state;
    expect(s.remoteSeq).toBe(300);
  });
  it('drops an old intent', () => {
    const s = { ...host(), remoteSeq: 3 };
    expect(pauseStep(s, recv({ t: 'pause-intent', match: MATCH, seq: 3, reason: 'menu', point: false }), env(0)).effects).toEqual([]);
  });
  it('ignores messages of another match', () => {
    expect(pauseStep(host(), recv({ t: 'pause-point', match: MATCH + 1 }), env(0)).effects).toEqual([]);
  });
  it('a state ack confirms the epoch; a stale one does not', () => {
    const paused = pauseStep(host(), { type: 'change', reason: 'menu' }, env(0)).state;
    const stale = pauseStep(paused, recv({ t: 'pause-state-ack', match: MATCH, rev: 0, seq: 0, point: false }), env(1)).state;
    expect(stale.agreed).toBe(-1);
    const ok = pauseStep(paused, recv({ t: 'pause-state-ack', match: MATCH, rev: paused.rev, seq: 0, point: false }), env(1)).state;
    expect(ok.agreed).toBe(paused.rev);
  });
  it('the first point bumps the epoch once', () => {
    const first = pauseStep(host(), { type: 'tick' }, env(0, true));
    expect(first.state).toMatchObject({ point: true, rev: 1 });
    const again = pauseStep(first.state, { type: 'tick' }, env(1, true));
    expect(again.state.rev).toBe(1);
  });
  it('a tick snapshots until the guest confirmed the epoch', () => {
    const paused = pauseStep(host(), { type: 'change', reason: 'menu' }, env(0)).state;
    expect(kinds(pauseStep(paused, { type: 'tick' }, env(10)).effects)).toEqual(['pause-state']);
  });
});

describe('pause machine: automatic end', () => {
  const agreedPause = (limit: number, point: boolean): { state: PauseState; now: number } => {
    let s = { ...host(), point };
    s = pauseStep(s, { type: 'change', reason: 'menu' }, env(0)).state;
    s = pauseStep(s, recv({ t: 'pause-state-ack', match: MATCH, rev: s.rev, seq: 0, point }), env(0)).state;
    return { state: s, now: limit };
  };
  it('a scoreless pause ends without a winner after the scoreless limit', () => {
    const { state, now } = agreedPause(SCORELESS_ABANDON_MS, false);
    expect(sent(pauseStep(state, { type: 'tick' }, env(now - 1)).effects).map(m => m.t)).toEqual([]);
    const due = pauseStep(state, { type: 'tick' }, env(now));
    expect(kinds(due.effects)).toEqual(['pause-state', 'pause-prepare', 'pause-prepare']);
    expect(due.state.pending).toEqual({ id: state.rev, winner: null, reason: 'scoreless' });
    expect(pauseView.locked(due.state)).toBe(true);
  });
  it('a pause during a point forfeits against the paused side', () => {
    const { state, now } = agreedPause(PAUSE_ABANDON_MS, true);
    const due = pauseStep(state, { type: 'tick' }, env(now));
    expect(due.state.pending).toEqual({ id: state.rev, winner: 1, reason: 'forfeit' });
  });
  it('both sides paused hold the clock', () => {
    let { state } = agreedPause(PAUSE_ABANDON_MS, true);
    state = pauseStep(state, recv({ t: 'pause-intent', match: MATCH, seq: 1, reason: 'menu', point: true }), env(1)).state;
    expect(pauseView.held(state)).toBe(true);
    expect(pauseStep(state, { type: 'tick' }, env(PAUSE_ABANDON_MS * 3)).state.pending).toBeNull();
  });
  it('the accept commits and finishes once', () => {
    const { state, now } = agreedPause(PAUSE_ABANDON_MS, true);
    const due = pauseStep(state, { type: 'tick' }, env(now)).state;
    const done = pauseStep(due, recv({ t: 'pause-accept', match: MATCH, rev: due.rev }), env(now));
    expect(kinds(done.effects)).toEqual(['pause-commit', 'ended']);
    expect(done.state.terminal).toEqual({ id: due.rev, winner: 1, reason: 'forfeit' });
    expect(pauseStep(done.state, recv({ t: 'pause-accept', match: MATCH, rev: due.rev }), env(now)).effects).toEqual([]);
  });
});

describe('pause machine: requested end', () => {
  it('the host may end only after the other side used its budget', () => {
    const g = (used: number): PauseState => ({ ...host(), point: true, agreed: 0, accounts: [{ reason: null, used: 0, elapsed: 0, held: 0, seq: 0 }, { reason: 'menu', used, elapsed: 0, held: 0, seq: 1 }] });
    expect(pauseStep(g(PAUSE_BUDGET_MS - 1), { type: 'requestEnd' }, env(0)).effects).toEqual([]);
    const ok = pauseStep(g(PAUSE_BUDGET_MS), { type: 'requestEnd' }, env(0));
    expect(ok.state.pending).toEqual({ id: 0, winner: 0, reason: 'forfeit' });
    expect(kinds(ok.effects)).toEqual(['pause-state', 'pause-prepare']);
  });
  it('the guest asks the host instead of ending itself', () => {
    const s: PauseState = { ...guest(), point: true, accounts: [{ reason: 'menu', used: PAUSE_BUDGET_MS, elapsed: 0, held: 0, seq: 1 }, { reason: null, used: 0, elapsed: 0, held: 0, seq: 0 }] };
    const r = pauseStep(s, { type: 'requestEnd' }, env(0));
    expect(sent(r.effects)).toEqual([{ t: 'pause-end-request', match: MATCH, rev: 0, seq: 0 }]);
    expect(r.state.pending).toBeNull();
  });
});

describe('pause machine: guest', () => {
  it('a pause is advertised and kept until the host state confirms it', () => {
    const paused = pauseStep(guest(), { type: 'change', reason: 'menu' }, env(0));
    expect(sent(paused.effects)).toEqual([{ t: 'pause-intent', match: MATCH, seq: 1, reason: 'menu', point: false }]);
    expect(paused.state.unconfirmed.size).toBe(1);
    expect(pauseView.playing(paused.state)).toBe(false);
    const accounts = currentAccounts(paused.state, 0);
    accounts[1] = { ...accounts[1]!, reason: 'menu', seq: 1 };
    const confirmed = pauseStep(paused.state, recv({ t: 'pause-state', match: MATCH, serial: 1, rev: 1, accounts, point: false }), env(1));
    expect(confirmed.state.unconfirmed.size).toBe(0);
    expect(kinds(confirmed.effects)).toEqual(['changed', 'pause-state-ack']);
  });
  it('an old state serial never replaces a newer one', () => {
    const accounts = currentAccounts(guest(), 0);
    const first = pauseStep(guest(), recv({ t: 'pause-state', match: MATCH, serial: 5, rev: 2, accounts, point: false }), env(0)).state;
    expect(first.rev).toBe(2);
    expect(pauseStep(first, recv({ t: 'pause-state', match: MATCH, serial: 4, rev: 3, accounts, point: false }), env(1)).effects).toEqual([]);
    expect(pauseStep(first, recv({ t: 'pause-state', match: MATCH, serial: 6, rev: 1, accounts, point: false }), env(1)).effects).toEqual([]);
  });
  it('a point seen by the guest is reported once', () => {
    const first = pauseStep(guest(), { type: 'tick' }, env(0, true));
    expect(sent(first.effects)).toEqual([{ t: 'pause-point', match: MATCH }]);
    expect(first.state.ownPoint).toBe(true);
    expect(sent(pauseStep(first.state, { type: 'tick' }, env(1, true)).effects)).toEqual([]);
  });
  it('refuses a forfeit against itself without its own pause proof', () => {
    const s: PauseState = { ...guest(), point: true, rev: 1, accounts: [{ reason: 'menu', used: 0, elapsed: 0, held: 0, seq: 1 }, { reason: 'menu', used: 0, elapsed: 0, held: 0, seq: 0 }] };
    const prepare: PauseWire = { t: 'pause-prepare', match: MATCH, rev: 1, result: { id: 1, winner: 0, reason: 'forfeit' } };
    expect(pauseStep(s, recv(prepare), env(PAUSE_ABANDON_MS)).effects).toEqual([]);
  });
});

describe('pause machine: connection loss and recovery', () => {
  it('a disconnect drops the pending result, freezes the clock and banks elapsed time', () => {
    let s = pauseStep(host(), { type: 'change', reason: 'menu' }, env(0)).state;
    s = { ...s, pending: { id: 1, winner: 0, reason: 'forfeit' }, agreed: 1 };
    const down = pauseStep(s, { type: 'disconnect' }, env(500)).state;
    expect(down).toMatchObject({ connected: false, pending: null, agreed: -1 });
    expect(down.accounts[0]).toMatchObject({ used: 500, elapsed: 0 });
    expect(currentAccounts(down, 9_999)[0]!.elapsed).toBe(0);
  });
  it('a second disconnect only clears the restoring flag', () => {
    const down = pauseStep(host(), { type: 'disconnect' }, env(0)).state;
    const restoring = pauseStep(down, { type: 'reconnect' }, env(1)).state;
    expect(restoring.restoring).toBe(true);
    expect(pauseStep(restoring, { type: 'disconnect' }, env(2)).state.restoring).toBe(false);
  });
  it('a reconnect sends the opening checkpoint and repeats it on every tick', () => {
    const down = pauseStep(guest(), { type: 'disconnect' }, env(0)).state;
    const r = pauseStep(down, { type: 'reconnect' }, env(1));
    expect(sent(r.effects)).toMatchObject([{ t: 'pause-sync', seq: 0, reason: null, reply: false, result: null }]);
    expect(kinds(pauseStep(r.state, { type: 'tick' }, env(2)).effects)).toContain('pause-sync');
  });
  it('the peer sync completes the recovery and is answered once', () => {
    const down = pauseStep(host(), { type: 'disconnect' }, env(0)).state;
    const restoring = pauseStep(down, { type: 'reconnect' }, env(1)).state;
    const sync: PauseWire = { t: 'pause-sync', match: MATCH, seq: 2, reason: 'menu', point: false, serial: 0, reply: false, result: null };
    const done = pauseStep(restoring, recv(sync), env(2));
    expect(done.state).toMatchObject({ connected: true, restoring: false, remoteSeq: 2 });
    expect(done.effects.map(e => e.k)).toContain('reconnected');
    expect(sent(done.effects).filter(m => m.t === 'pause-sync')).toHaveLength(1);
    expect(done.state.accounts[1]).toMatchObject({ reason: 'menu', seq: 2 });
  });
  it('ignores everything but a sync while disconnected', () => {
    const down = pauseStep(host(), { type: 'disconnect' }, env(0)).state;
    expect(pauseStep(down, recv({ t: 'pause-point', match: MATCH }), env(1)).effects).toEqual([]);
  });
});

describe('pause machine: terminal result', () => {
  const terminal = { id: 1, winner: 1 as Side, reason: 'forfeit' as const };
  it('after the end only a sync is answered, and a restoring peer reconnects', () => {
    const s: PauseState = { ...host(), terminal, connected: false, restoring: true };
    expect(pauseStep(s, recv({ t: 'pause-point', match: MATCH }), env(0)).effects).toEqual([]);
    const r = pauseStep(s, recv({ t: 'pause-sync', match: MATCH, seq: 0, reason: null, point: true, serial: 0, reply: false, result: null }), env(0));
    expect(kinds(r.effects)).toEqual(['reconnected', 'pause-sync']);
    expect(sent(r.effects)[0]).toMatchObject({ reply: true, result: terminal });
  });
  it('a lost commit is replayed only for the exact outcome the guest accepted', () => {
    const base: PauseState = { ...guest(), connected: false, restoring: true, accepted: terminal };
    const sync = (result: typeof terminal): PauseWire => ({ t: 'pause-sync', match: MATCH, seq: 0, reason: null, point: true, serial: 0, reply: true, result });
    const ok = pauseStep(base, recv(sync(terminal)), env(0));
    expect(kinds(ok.effects)).toEqual(['reconnected', 'ended']);
    expect(ok.state.terminal).toEqual(terminal);
    const other = pauseStep(base, recv(sync({ ...terminal, winner: 0 })), env(0));
    expect(other.state.terminal).toBeNull();
    expect(other.effects.some(e => e.k === 'ended')).toBe(false);
  });
});
