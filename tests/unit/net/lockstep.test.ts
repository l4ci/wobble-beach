import { describe, expect, it } from 'vitest';
import { createLockstep, MAX_VERIFY_LAG, REMOTE_TICK_WINDOW, RESEND_WINDOW, type Lockstep } from '../../../src/net/lockstep';
import { IDLE } from '../../../src/sim/input-frame';
import type { NetMsg } from '../../../src/net/protocol';
import type { InputFrame } from '../../../src/sim/types';

const frame = (axis: number): InputFrame => ({ ...IDLE, axis });
const input = (tick: number, axis: number): NetMsg => ({ t: 'input', tick, frame: frame(axis) });
const lockstep = (side: 0 | 1 = 0, delay = 2, checksumEvery = 30) => createLockstep({ side, delay, checksumEvery });

type Checkpoint = Extract<NetMsg, { t: 'checksum' }>;
const checkpoints = (l: Lockstep) => l.outbox().filter((m): m is Checkpoint => m.t === 'checksum');

describe('inputsFor', () => {
  it('plays idle for both sides before the delay has passed, whatever has arrived', () => {
    const l = lockstep(0, 2);
    expect(l.inputsFor(0)).toEqual([IDLE, IDLE]);
    expect(l.inputsFor(1)).toEqual([IDLE, IDLE]);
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
  it('takes crouch and dive from the other side only in a playtest match (#2982)', () => {
    const low: NetMsg = { t: 'input', tick: 0, frame: { ...IDLE, crouch: true } };
    const normal = lockstep(0, 0), playtest = createLockstep({ side: 0, delay: 0, checksumEvery: 30, moves: true });
    for (const l of [normal, playtest]) { l.pushLocal(0, IDLE); l.pushRemote(low); }
    expect(normal.inputsFor(0)).toBeNull();
    expect(playtest.inputsFor(0)).toEqual([IDLE, { ...IDLE, crouch: true }]);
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
    l.pushRemote({ t: 'checksum', tick: 0, sum: 2, inputs: checkpoints(l)[0]!.inputs });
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
  it('1864 cannot advance the receive window with remote frames and checkpoints while the local tick stands still', () => {
    const l = lockstep(0, 0, 1);
    for (let tick = 0; tick < 3 * REMOTE_TICK_WINDOW; tick++) l.pushRemote(input(tick, 0.5));
    expect(l.remoteNext).toBe(REMOTE_TICK_WINDOW);
    // The flood filled the contiguous prefix, but cannot make this checkpoint admissible.
    l.pushRemote({ t: 'checksum', tick: REMOTE_TICK_WINDOW, sum: 999, inputs: 0 });
    for (let tick = 0; tick <= REMOTE_TICK_WINDOW; tick++) {
      l.pushLocal(tick, frame(1));
      if (tick === REMOTE_TICK_WINDOW) l.pushRemote(input(tick, 0.5)); // a resend after local progress now fits
      expect(l.inputsFor(tick)).toEqual([frame(1), frame(0.5)]);
      l.executed(tick, () => 7);
      for (const checkpoint of checkpoints(l)) l.pushRemote(checkpoint);
    }
    expect(l.remoteNext).toBe(REMOTE_TICK_WINDOW + 1);
    expect(l.state).toBe('running');
    expect(l.verifiedThrough).toBe(REMOTE_TICK_WINDOW);
  });
  it('a duplicate does not replace the frame that arrived first', () => {
    const l = lockstep(0, 0);
    l.pushLocal(0, frame(1));
    l.pushRemote(input(0, 0.5));
    l.pushRemote(input(0, 0.9));
    expect(l.inputsFor(0)).toEqual([frame(1), frame(0.5)]);
  });
  it('drops frames and checkpoints at or beyond the window after the local sampling tick (#712, #1864)', () => {
    const l = lockstep(0, 0, 30);
    l.pushRemote(input(REMOTE_TICK_WINDOW, 0.5));
    l.pushRemote({ t: 'checksum', tick: REMOTE_TICK_WINDOW * 2 - 1, sum: 1, inputs: 1 });
    l.pushRemote(input(Number.MAX_SAFE_INTEGER, 0.5));
    l.pushRemote(input(REMOTE_TICK_WINDOW - 1, 0.7));   // the last tick inside the window is kept
    for (let t = 0; t < REMOTE_TICK_WINDOW - 1; t++) l.pushRemote(input(t, 0.1));
    expect(l.remoteNext).toBe(REMOTE_TICK_WINDOW);   // the dropped frame at the window is missing, not held
    l.pushLocal(REMOTE_TICK_WINDOW - 1, frame(1));
    expect(l.inputsFor(REMOTE_TICK_WINDOW - 1)).toEqual([frame(1), frame(0.7)]);
    l.pushRemote(input(REMOTE_TICK_WINDOW, 0.5));   // local sampling moved the window: the same frame now counts
    expect(l.remoteNext).toBe(REMOTE_TICK_WINDOW + 1);
  });
  it('far-future ticks in descending order keep nothing (#712)', () => {
    const l = lockstep(0, 0);
    for (let t = 40_000; t > 0; t--) l.pushRemote(input(REMOTE_TICK_WINDOW + t, 0.5));
    l.pushLocal(0, frame(1)); l.pushRemote(input(0, 0.2));
    expect(l.remoteNext).toBe(1);
    expect(l.predictedInputsFor(1)).toBeNull();   // no local frame at 1; nothing of the flood is visible
  });
  it('a handshake message changes nothing', () => {
    const l = lockstep(0, 0);
    l.pushRemote({ t: 'ping', n: 0 });
    expect(l.state).toBe('running');
    expect(l.inputsFor(0)).toBeNull();
  });
});

/** Two peers that play the same honest frames. `run` executes a tick on both with the given state sums. */
function twins(every = 30) {
  const a = lockstep(0, 0, every), b = lockstep(1, 0, every);
  return {
    a, b,
    run(t: number, sumA = 1, sumB = sumA, axisA = 0.1, axisB = 0.2) {
      a.pushLocal(t, frame(0.1)); a.pushRemote(input(t, axisB));
      b.pushLocal(t, frame(0.2)); b.pushRemote(input(t, axisA));
      a.executed(t, () => sumA); b.executed(t, () => sumB);
    },
  };
}

describe('checkpoints', () => {
  it('sends one per checksumEvery ticks, computing the state sum only then (AC-5)', () => {
    const l = lockstep(0, 0, 30);
    let computed = 0;
    for (let t = 0; t < 90; t++) {
      l.pushLocal(t, frame(1)); l.pushRemote(input(t, 1));
      l.executed(t, () => { computed++; return t * 7; });
    }
    expect(checkpoints(l).map(m => [m.tick, m.sum])).toEqual([[29, 203], [59, 413], [89, 623]]);
    expect(computed).toBe(3);
  });
  it('holds a remote checkpoint for a tick it has not run yet and flags the mismatch when it gets there', () => {
    const { a, b, run } = twins();
    for (let t = 0; t < 29; t++) run(t);
    b.pushLocal(29, frame(0.2)); b.pushRemote(input(29, 0.1));
    b.executed(29, () => 111);
    a.pushRemote(checkpoints(b)[0]!);
    expect(a.state).toBe('running');
    expect(a.desyncAt).toBeNull();
    a.pushLocal(29, frame(0.1)); a.pushRemote(input(29, 0.2));
    a.executed(29, () => 222);
    expect(a.state).toBe('desync');
    expect(a.desyncAt).toBe(29);
  });
  it('flags a state mismatch when the remote checkpoint arrives after its own', () => {
    const { a, b, run } = twins();
    for (let t = 0; t < 30; t++) run(t, 222, 111);
    expect(a.state).toBe('running');
    a.pushRemote(checkpoints(b)[0]!);
    expect(a.state).toBe('desync');
    expect(a.desyncAt).toBe(29);
  });
  it('flags an input mismatch although the state sums agree', () => {
    const { a, b, run } = twins();
    for (let t = 0; t < 30; t++) run(t, 5, 5, 0.1, t === 7 ? 0.9 : 0.2);
    const [fromA] = checkpoints(a), [fromB] = checkpoints(b);
    expect(fromA!.sum).toBe(fromB!.sum);
    expect(fromA!.inputs).not.toBe(fromB!.inputs);
    a.pushRemote(fromB!); b.pushRemote(fromA!);
    for (const l of [a, b]) { expect(l.state).toBe('desync'); expect(l.desyncAt).toBe(29); }
  });
  it('hashes only the frames since the previous checkpoint', () => {
    const { a, run } = twins(2);
    for (let t = 0; t < 4; t++) run(t);
    const [first, second] = checkpoints(a);
    expect(second!.inputs).toBe(first!.inputs);
  });
  it('sees the frame of every tick in the window, null and number dragX apart', () => {
    const inputsOf = (frames: InputFrame[]) => {
      const l = lockstep(0, 0, frames.length);
      frames.forEach((f, t) => { l.pushLocal(t, f); l.pushRemote(input(t, 0)); l.executed(t, () => 0); });
      return checkpoints(l)[0]!.inputs;
    };
    const honest = [frame(0), frame(0)];
    for (const forged of [{ left: true }, { right: true }, { jump: true }, { jumpPressed: true }, { axis: 0.5 }, { dragX: 0 }]) {
      expect(inputsOf([{ ...IDLE, ...forged }, frame(0)]), JSON.stringify(forged)).not.toBe(inputsOf(honest));
      expect(inputsOf([frame(0), { ...IDLE, ...forged }]), JSON.stringify(forged)).not.toBe(inputsOf(honest));
    }
  });
  it('-0 and 0 are the same input: a JSON wire loses the sign, which is no forgery', () => {
    const inputsOf = (axis: number) => {
      const l = lockstep(0, 0, 1);
      l.pushLocal(0, frame(axis)); l.pushRemote(input(0, 0)); l.executed(0, () => 0);
      return checkpoints(l)[0]!.inputs;
    };
    expect(inputsOf(-0)).toBe(inputsOf(0));
  });
  it('inputs is an unsigned 32-bit integer', () => {
    const { a, run } = twins();
    for (let t = 0; t < 30; t++) run(t);
    const { inputs } = checkpoints(a)[0]!;
    expect(Number.isInteger(inputs) && inputs >= 0 && inputs <= 0xffffffff).toBe(true);
  });
  it('equal checkpoints stay in sync, also duplicated and out of order', () => {
    const { a, b, run } = twins();
    for (let t = 0; t < 60; t++) run(t);
    const [first, second] = checkpoints(b);
    for (const m of [second!, first!, first!]) a.pushRemote(m);
    expect(a.state).toBe('running');
    expect(a.desyncAt).toBeNull();
  });
  it('desyncAt is the earliest mismatch, whichever message came first', () => {
    const { a, b, run } = twins();
    for (let t = 0; t < 60; t++) run(t, 1, 9);
    const [first, second] = checkpoints(b);
    a.pushRemote(second!);
    a.pushRemote(first!);
    expect(a.desyncAt).toBe(29);
  });
  it('refuses a tick that ran without its frames', () => {
    expect(() => lockstep(0, 0, 30).executed(0, () => 0)).toThrow(/without/);
  });
});

describe('options', () => {
  it.each([{ delay: -1, checksumEvery: 30 }, { delay: 1.5, checksumEvery: 30 }, { delay: 0, checksumEvery: 0 }])('refuses %o', o => {
    expect(() => createLockstep({ side: 0, ...o })).toThrow(RangeError);
  });
});

describe('verifiedThrough', () => {
  function run(l: Lockstep, ticks: number): Checkpoint[] {
    const out: Checkpoint[] = [];
    for (let t = 0; t < ticks; t++) { l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0)); l.inputsFor(t); l.executed(t, () => 7); out.push(...checkpoints(l)); }
    return out;
  }
  it('is the last checkpoint tick up to which every checkpoint has been compared and agrees', () => {
    const l = lockstep(0, 0, 2);
    expect(l.verifiedThrough).toBe(-1);
    const own = run(l, 6);   // checkpoints at ticks 1, 3, 5
    expect(own.map(c => c.tick)).toEqual([1, 3, 5]);
    l.pushRemote(own[1]);   // tick 3 first: tick 1 is still unverified
    expect(l.verifiedThrough).toBe(-1);
    l.pushRemote(own[0]);
    expect(l.verifiedThrough).toBe(3);
    l.pushRemote(own[2]);
    expect(l.verifiedThrough).toBe(5);
  });
  it('a mismatch is a desync and verifies nothing', () => {
    const l = lockstep(0, 0, 2);
    const own = run(l, 2);
    l.pushRemote({ ...own[0], sum: own[0].sum + 1 });
    expect(l.state).toBe('desync');
    expect(l.verifiedThrough).toBe(-1);
  });
});

describe('resendFrom', () => {
  it('puts exactly the local frames from the tick on back into the outbox, and nothing the other side sent', () => {
    const l = lockstep(0, 2);
    for (let t = 0; t < 6; t++) { l.pushLocal(t, frame(t / 10)); l.pushRemote(input(t, -t / 10)); }
    l.outbox();
    l.resendFrom(3);
    expect(l.outbox()).toEqual([input(3, 0.3), input(4, 0.4), input(5, 0.5)]);
    expect(l.outbox()).toEqual([]);
  });
  it('sends the local checkpoints from the second tick (default: the same tick) again', () => {
    const l = lockstep(0, 0, 2);
    for (let t = 0; t < 6; t++) { l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0)); l.inputsFor(t); l.executed(t, () => 7); }
    l.outbox();
    l.resendFrom(6, 3);
    expect(l.outbox().map(m => m.t === 'checksum' ? m.tick : -1)).toEqual([3, 5]);
  });
  it('never resends frames the other side ran up to the verified checkpoint (#712)', () => {
    const delay = 2, l = lockstep(0, delay, 30);
    for (let t = 0; t < 70; t++) { l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0)); if (t >= delay) l.executed(t - delay, () => 7); }
    for (const m of l.outbox()) if (m.t === 'checksum') l.pushRemote(m);   // the peer agrees on ticks 29 and 59
    expect(l.verifiedThrough).toBe(59);
    l.resendFrom(0, 60);
    const ticks = l.outbox().map(m => (m.t === 'input' ? m.tick : -1));
    expect(ticks[0]).toBe(59 + 1 - delay);   // tick 59 ran on the frame sampled at 57: the peer has 0..57
    expect(ticks.at(-1)).toBe(69);
  });
  it('a frame sent twice changes nothing on the other side', () => {
    const [a, b] = [lockstep(0, 1), lockstep(1, 1)];
    a.pushLocal(0, frame(0.5)); b.pushLocal(0, frame(-0.5));
    for (const m of a.outbox()) b.pushRemote(m);
    for (const m of b.outbox()) a.pushRemote(m);
    const before = b.inputsFor(1);
    a.resendFrom(0);
    for (const m of a.outbox()) b.pushRemote(m);
    expect(b.inputsFor(1)).toEqual(before);
    expect(b.state).toBe('running');
  });
  it('puts at most RESEND_WINDOW ticks of frames, and of checkpoints, into one resend, from its start on (#1862)', () => {
    const frames = lockstep(0, 2);
    for (let t = 0; t < 3 * RESEND_WINDOW; t++) frames.pushLocal(t, frame(0));
    frames.outbox();
    frames.resendFrom(0);
    expect(frames.outbox().map(m => (m.t === 'input' ? m.tick : -1))).toEqual(Array.from({ length: RESEND_WINDOW }, (_, i) => i));
    const sums = lockstep(0, 0, 2);
    for (let t = 0; t < 3 * RESEND_WINDOW; t++) {
      sums.pushLocal(t, frame(0)); sums.pushRemote(input(t, 0)); sums.executed(t, () => 7);
      for (const c of checkpoints(sums)) sums.pushRemote(c);   // the peer agrees on every checkpoint
    }
    sums.resendFrom(3 * RESEND_WINDOW, 0);
    expect(checkpoints(sums).map(c => c.tick)).toEqual(Array.from({ length: RESEND_WINDOW / 2 }, (_, i) => 2 * i + 1));
  });
});

describe('a peer that withholds its checkpoints (#1862)', () => {
  /**
   * Runs on frames from both sides. The peer never sends a checkpoint and asks for everything every 15 ticks (250 ms),
   * the way a `sync` with `remoteNext: 0, verified: -1` makes `online-match` call `resendFrom(0, 0)`.
   */
  function withholding(l: Lockstep, delay: number, ticks: number): { ran: number; largest: number } {
    let ran = 0, largest = 0;
    for (let t = 0; t < ticks && l.state !== 'desync'; t++) {
      l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0));
      if (t >= delay && l.inputsFor(t - delay)) { l.executed(t - delay, () => 7); ran++; }
      l.outbox();
      if (t % 15 === 14) { l.resendFrom(0, 0); largest = Math.max(largest, l.outbox().length); }
    }
    return { ran, largest };
  }
  it('ends as a desync at the first checkpoint it never confirmed, once this side ran MAX_VERIFY_LAG ticks past it', () => {
    const delay = 2, l = lockstep(0, delay, 30);
    for (let t = 0; t < MAX_VERIFY_LAG + delay; t++) { l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0)); if (t >= delay) l.executed(t - delay, () => 7); }
    expect(l.state).toBe('running');   // ticks 0..MAX_VERIFY_LAG-1 ran with nothing verified: a lag of MAX_VERIFY_LAG is allowed
    l.pushLocal(MAX_VERIFY_LAG + delay, frame(0)); l.pushRemote(input(MAX_VERIFY_LAG + delay, 0));
    l.executed(MAX_VERIFY_LAG, () => 7);
    expect(l.state).toBe('desync');
    expect(l.desyncAt).toBe(29);
    expect(l.inputsFor(MAX_VERIFY_LAG + 1)).toBeNull();
  });
  it('keeps every resend within the window and ends the match long before ten minutes', () => {
    const delay = 2, checksumEvery = 30, l = lockstep(0, delay, checksumEvery);
    const { ran, largest } = withholding(l, delay, 36_000);   // ten minutes at 60 ticks a second
    expect(l.state).toBe('desync');
    expect(ran).toBe(MAX_VERIFY_LAG + 1);
    expect(largest).toBeLessThanOrEqual(RESEND_WINDOW + RESEND_WINDOW / checksumEvery);
  });
  it('an honest peer, whose checkpoints come with its frames, never runs into the lag', () => {
    const delay = 2, l = lockstep(0, delay, 30);
    for (let t = 0; t < 3 * MAX_VERIFY_LAG; t++) {
      l.pushLocal(t, frame(0)); l.pushRemote(input(t, 0));
      if (t >= delay) l.executed(t - delay, () => 7);
      for (const c of checkpoints(l)) l.pushRemote(c);
    }
    expect(l.state).toBe('running');
    expect(l.verifiedThrough).toBe(3 * MAX_VERIFY_LAG - 31);
  });
});

describe('framesThrough', () => {
  it('lists the frames of ticks 0..n-1 as the sim ran them, side 0 first, whichever side this is', () => {
    const l = lockstep(1, 3);
    for (let t = 0; t < 3; t++) { l.pushLocal(t, frame(10 + t)); l.pushRemote(input(t, 20 + t)); }
    const axes = l.framesThrough(5).map(([a, b]) => [a.axis, b.axis]);
    expect(axes).toEqual([[0, 0], [0, 0], [0, 0], [20, 10], [21, 11]]);
  });
  it('throws for a tick whose frames are missing', () => {
    expect(() => lockstep(0, 2).framesThrough(3)).toThrow();
  });
});

describe('immutable actual ledger and chronological prediction (#260)', () => {
  it('owns each input even if its caller or a transport consumer mutates their frame', () => {
    const l = lockstep(0, 0), own = { ...frame(1) }, other = { ...frame(-1) };
    l.pushLocal(0, own); l.pushRemote({ t: 'input', tick: 0, frame: other });
    own.axis = 0; other.axis = 0;
    expect(l.framesThrough(1)[0], 'actual-input replay must retain the original inputs').toEqual([frame(1), frame(-1)]);
    const sent = l.outbox()[0];
    if (sent.t !== 'input') throw new Error('expected outbound input');
    Reflect.set(sent.frame, 'axis', 0);
    expect(l.framesThrough(1)[0]).toEqual([frame(1), frame(-1)]);
  });
  it('repeats held fields but never a predicted edge or a future actual input', () => {
    const l = lockstep(0, 0);
    for (let t = 0; t < 6; t++) l.pushLocal(t, frame(0));
    const held = { ...IDLE, left: true, right: true, axis: .7, dragX: 640, jump: true, jumpPressed: true };
    l.pushRemote({ t: 'input', tick: 2, frame: held });
    l.pushRemote({ t: 'input', tick: 5, frame: frame(-1) });
    expect(l.predictedInputsFor(1)?.[1]).toEqual(IDLE);
    expect(l.predictedInputsFor(2)?.[1]).toEqual(held);
    expect(l.predictedInputsFor(4)?.[1]).toEqual({ ...held, jumpPressed: false });
    expect(l.inputsFor(4)).toBeNull();
  });
});

describe('the input log (#830)', () => {
  it('keeps one frame object per run of equal frames, and framesThrough returns the same frames as before', () => {
    const l = lockstep(0, 0);
    const TICKS = 2000;
    const axisAt = (t: number) => Math.floor(t / 100) % 2;   // a change every 100 ticks
    for (let t = 0; t < TICKS; t++) {
      l.pushLocal(t, frame(axisAt(t))); l.pushRemote(input(t, 0.5));
      expect(l.inputsFor(t)).not.toBeNull();
      l.executed(t, () => 1);
      for (const c of checkpoints(l)) l.pushRemote(c);   // the peer agrees: no verification lag (#1862)
    }
    const frames = l.framesThrough(TICKS);
    expect(frames).toHaveLength(TICKS);
    frames.forEach(([own, other], t) => { expect(own).toEqual(frame(axisAt(t))); expect(other).toEqual(frame(0.5)); });
    // `predictedInputsFor` hands out the stored objects themselves.
    const stored = Array.from({ length: TICKS }, (_, t) => l.predictedInputsFor(t)!).flat();
    expect(new Set(stored).size).toBe(TICKS / 100 + 1);   // 20 local runs, one remote run
    expect(stored.every(Object.isFrozen)).toBe(true);
  });
  it('a frame that differs in any field is a new object', () => {
    const l = lockstep(0, 0);
    const a: InputFrame = { ...IDLE, axis: 0.5 };
    for (const [t, f] of [a, { ...a, jump: true }, { ...a, jump: true, jumpPressed: true }, { ...a, dragX: 10 }, a].entries()) l.pushLocal(t, f);
    const stored = [0, 1, 2, 3, 4].map(t => l.predictedInputsFor(t)![0]);
    expect(new Set(stored).size).toBe(5);
  });
});
