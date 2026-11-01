import { describe, expect, it } from 'vitest';
import { createLockstep, IDLE_FRAME } from '../../../src/net/lockstep';
import type { NetMsg } from '../../../src/net/protocol';
import type { InputFrame } from '../../../src/sim/types';

const frame = (axis: number): InputFrame => ({ ...IDLE_FRAME, axis });
const input = (tick: number, axis: number): NetMsg => ({ t: 'input', tick, frame: frame(axis) });
const sumMsg = (tick: number, sum: number): NetMsg => ({ t: 'checksum', tick, sum });
const lockstep = (side: 0 | 1 = 0, delay = 2, checksumEvery = 30) => createLockstep({ side, delay, checksumEvery });

describe('inputsFor', () => {
  it('plays idle for both sides before the delay has passed, whatever has arrived', () => {
    const l = lockstep(0, 2);
    expect(l.inputsFor(0)).toEqual([IDLE_FRAME, IDLE_FRAME]);
    expect(l.inputsFor(1)).toEqual([IDLE_FRAME, IDLE_FRAME]);
  });
  it('tick t needs both frames sampled at t - delay, not earlier and not later ones', () => {
    const l = lockstep(0, 2);
    l.pushLocal(1, frame(0.1)); l.pushRemote(input(1, 0.2));
    l.pushLocal(0, frame(0.3));
    expect(l.inputsFor(2)).toBeNull();
    l.pushRemote(input(0, 0.4));
    expect(l.inputsFor(2)).toEqual([frame(0.3), frame(0.4)]);
    expect(l.inputsFor(3)).toEqual([frame(0.1), frame(0.2)]);
    expect(l.inputsFor(4)).toBeNull();
  });
  it('orders by side, not by local and remote', () => {
    const l = lockstep(1, 0);
    l.pushLocal(0, frame(0.5)); l.pushRemote(input(0, -0.5));
    expect(l.inputsFor(0)).toEqual([frame(-0.5), frame(0.5)]);
  });
  it('delay 0 runs a frame in the tick it was sampled', () => {
    const l = lockstep(0, 0);
    expect(l.inputsFor(0)).toBeNull();
    l.pushLocal(0, frame(1)); l.pushRemote(input(0, -1));
    expect(l.inputsFor(0)).toEqual([frame(1), frame(-1)]);
  });
});

describe('state', () => {
  it('is waiting exactly while the last inputsFor had nothing to give', () => {
    const l = lockstep(0, 0);
    expect(l.state).toBe('running');
    l.inputsFor(0);
    expect(l.state).toBe('waiting');
    l.pushLocal(0, frame(1)); l.pushRemote(input(0, 1));
    l.inputsFor(0);
    expect(l.state).toBe('running');
  });
  it('desync is final and hands out no further inputs', () => {
    const l = lockstep(0, 0, 1);
    l.pushLocal(0, frame(1)); l.pushRemote(input(0, 1));
    l.executed(0, () => 1);
    l.pushRemote(sumMsg(0, 2));
    expect(l.inputsFor(0)).toBeNull();
    expect(l.state).toBe('desync');
  });
});

describe('outbox', () => {
  it('queues each local frame once and drains', () => {
    const l = lockstep(0, 2);
    l.pushLocal(0, frame(1));
    l.pushLocal(0, frame(1));
    l.pushLocal(1, frame(2));
    expect(l.outbox()).toEqual([input(0, 1), input(1, 2)]);
    expect(l.outbox()).toEqual([]);
  });
});

describe('remote messages (AC-3)', () => {
  it('a duplicate does not replace the frame that arrived first', () => {
    const l = lockstep(0, 0);
    l.pushLocal(0, frame(1));
    l.pushRemote(input(0, 0.5));
    l.pushRemote(input(0, 0.9));
    expect(l.inputsFor(0)).toEqual([frame(1), frame(0.5)]);
  });
  it('a hello changes nothing', () => {
    const l = lockstep(0, 0);
    l.pushRemote({ t: 'hello' });
    expect(l.state).toBe('running');
    expect(l.inputsFor(0)).toBeNull();
  });
});

describe('checksums', () => {
  it('sends one per checksumEvery ticks, computing only what it sends (AC-5)', () => {
    const l = lockstep(0, 0, 30);
    let computed = 0;
    for (let t = 0; t < 90; t++) l.executed(t, () => { computed++; return t * 7; });
    expect(l.outbox()).toEqual([sumMsg(29, 203), sumMsg(59, 413), sumMsg(89, 623)]);
    expect(computed).toBe(3);
  });
  it('holds a remote sum for a tick it has not executed yet and flags the mismatch when it gets there', () => {
    const l = lockstep(0, 0, 30);
    l.pushRemote(sumMsg(29, 111));
    expect(l.state).toBe('running');
    expect(l.desyncAt).toBeNull();
    l.executed(29, () => 222);
    expect(l.state).toBe('desync');
    expect(l.desyncAt).toBe(29);
  });
  it('flags a mismatch when the remote sum arrives after its own', () => {
    const l = lockstep(0, 0, 30);
    l.executed(29, () => 222);
    expect(l.state).toBe('running');
    l.pushRemote(sumMsg(29, 111));
    expect(l.state).toBe('desync');
    expect(l.desyncAt).toBe(29);
  });
  it('equal sums stay in sync, also duplicated and out of order', () => {
    const l = lockstep(0, 0, 30);
    l.pushRemote(sumMsg(59, 2));
    l.executed(29, () => 1);
    l.pushRemote(sumMsg(29, 1));
    l.pushRemote(sumMsg(29, 1));
    l.executed(59, () => 2);
    expect(l.state).toBe('running');
    expect(l.desyncAt).toBeNull();
  });
  it('desyncAt is the earliest mismatch, whichever message came first', () => {
    const l = lockstep(0, 0, 30);
    l.executed(29, () => 1);
    l.executed(59, () => 2);
    l.pushRemote(sumMsg(59, 9));
    l.pushRemote(sumMsg(29, 9));
    expect(l.desyncAt).toBe(29);
  });
});

describe('options', () => {
  it.each([{ delay: -1, checksumEvery: 30 }, { delay: 1.5, checksumEvery: 30 }, { delay: 0, checksumEvery: 0 }])('refuses %o', o => {
    expect(() => createLockstep({ side: 0, ...o })).toThrow(RangeError);
  });
});
