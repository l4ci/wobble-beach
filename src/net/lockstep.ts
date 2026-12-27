import { FNV_OFFSET } from '../sim/checksum';
import { canonical, equal, IDLE, mixHash } from '../sim/input-frame';
import type { InputFrame, Side } from '../sim/types';
import type { NetMsg } from './protocol';

export type LockstepState = 'running' | 'waiting' | 'desync';

/** The sampled inputs of both sides from tick 0 on, side 0 first, without a gap, and the last checkpoint both sides agreed on (-1: none). */
export interface LockstepPast { frames: [InputFrame[], InputFrame[]]; verified: number }

export interface LockstepOptions {
  side: Side;
  /** Ticks between sampling a frame and running it. Fixed for the match. */
  delay: number;
  /** A forged frame is flagged within `checksumEvery` + `delay` + the channel's latency in ticks: the 60-tick bound holds while that sum stays below 60. */
  checksumEvery: number;
  /** A playtest match (#2982): crouch and dive are allowed. In every other match a frame that carries one is dropped like any malformed message. */
  moves?: boolean;
}

/** Transport-independent lockstep for one side: the frame sampled at tick t runs at t + delay, on both sides. */
export interface Lockstep {
  /** Records the frame sampled at `tick` and queues it for the other side. A second push for a tick is ignored. */
  pushLocal(tick: number, frame: InputFrame): void;
  /** Takes any message off the channel, in any order, any number of times: the first frame of a tick stands. */
  pushRemote(msg: NetMsg): void;
  /** Both frames for running `tick`, side 0 first; null while one is missing and after a desync. Records whether the tick had to wait, for `state`. */
  inputsFor(tick: number): [InputFrame, InputFrame] | null;
  /** Actual local input and the latest preceding remote input, without repeating jump edges. */
  predictedInputsFor(tick: number): [InputFrame, InputFrame] | null;
  /** Tick `tick` has run, on the frames `inputsFor` gave. `checksum` is called only when this tick is a checkpoint. */
  executed(tick: number, checksum: () => number): void;
  /**
   * Puts the local frames sampled at `tick` or later, and the local checkpoints at `checkpointsFrom` (default `tick`) or
   * later, into the outbox again: after a new link, for what the old one lost. The other side drops what it has.
   * Frames never go back past `verifiedThrough`: the other side ran that checkpoint, so it has every frame it needed.
   * Each of the two runs covers at most `RESEND_WINDOW` ticks from its start.
   */
  resendFrom(tick: number, checkpointsFrom?: number): void;
  /**
   * The frames of ticks `0..ticks-1` as the sim ran them, side 0 first, whichever side this is: the input log of the
   * match. Throws for a tick that never ran (its frames are missing). A `-0` is stored as `0`, the way the wire has it.
   */
  framesThrough(ticks: number): [InputFrame, InputFrame][];
  /** The same for the ticks `from` to `to`, the last one left out. */
  framesBetween(from: number, to: number): [InputFrame, InputFrame][];
  /** What this side holds of the match, for a player whose page lost it. */
  past(): LockstepPast;
  /** Takes over the past of a match on a fresh lockstep: nothing of it goes into the outbox, the other side has it. */
  restore(past: LockstepPast): void;
  /** Drains what is to be sent. */
  outbox(): NetMsg[];
  readonly state: LockstepState;
  /**
   * The earliest checkpoint both sides ran and disagree on, in the state or in the frames since the checkpoint before; or
   * the checkpoint the other side still has not confirmed when this side runs `MAX_VERIFY_LAG` ticks past the last verified one.
   */
  readonly desyncAt: number | null;
  /** The last checkpoint tick up to which every checkpoint was compared with the other side's and agrees; -1 before the first. */
  readonly verifiedThrough: number;
  /** First missing actual remote sampling tick, independent of presentation progress. */
  readonly remoteNext: number;
  readonly delay: number;
}

type Checkpoint = Extract<NetMsg, { t: 'checksum' }>;

/**
 * Remote frames and checkpoints are kept only for ticks below the latest local sampling tick + `REMOTE_TICK_WINDOW`.
 * An honest peer samples at most two prediction limits plus twice the delay ahead, a few dozen ticks. Only local
 * progress advances this window; a dropped frame comes again with the next `sync`.
 */
export const REMOTE_TICK_WINDOW = 600;

/**
 * Ticks this side may run past its last verified checkpoint. An honest peer's checkpoint travels ahead of the frames this
 * side runs on (one ordered channel), so its lag stays at a checkpoint interval plus a few dozen ticks; a peer that
 * withholds checkpoints runs into this and the match ends as a desync at the checkpoint it never confirmed (#1862).
 */
export const MAX_VERIFY_LAG = 600;

/**
 * One `resendFrom` puts at most this many ticks of frames, and of checkpoints, into the outbox, from its start on: the
 * other side keeps nothing past its local sampling tick + `REMOTE_TICK_WINDOW` anyway, and a peer that asks again cannot
 * make one resend grow with the match (#1862).
 */
export const RESEND_WINDOW = REMOTE_TICK_WINDOW;

export function createLockstep({ side, delay, checksumEvery, moves = false }: LockstepOptions): Lockstep {
  if (!Number.isInteger(delay) || delay < 0) throw new RangeError(`delay ${delay}`);
  if (!Number.isInteger(checksumEvery) || checksumEvery < 1) throw new RangeError(`checksumEvery ${checksumEvery}`);

  const local = new Map<number, InputFrame>();
  const remote = new Map<number, InputFrame>();
  const remoteTicks: number[] = [];
  let remoteNext = 0;
  let localTick = 0;
  function upperBound(tick: number): number {
    let lo = 0, hi = remoteTicks.length;
    while (lo < hi) { const mid = (lo + hi) >>> 1; if (remoteTicks[mid]! <= tick) lo = mid + 1; else hi = mid; }
    return lo;
  }
  /** Most frames repeat the one before: the log keeps one frozen object per run of equal frames, not one per tick. */
  let lastLocal: InputFrame | null = null, lastRemote: InputFrame | null = null;
  const localSums = new Map<number, Checkpoint>();
  const remoteSums = new Map<number, Checkpoint>();
  let inputHash = FNV_OFFSET;
  let queue: NetMsg[] = [];
  let waiting = false;
  let desyncAt: number | null = null;
  const agreed = new Set<number>();
  let nextToVerify = checksumEvery - 1;

  function compare(tick: number): void {
    const own = localSums.get(tick), other = remoteSums.get(tick);
    if (!own || !other) return;
    if (own.sum === other.sum && own.inputs === other.inputs) {
      agreed.add(tick);
      while (agreed.has(nextToVerify)) nextToVerify += checksumEvery;
      return;
    }
    if (desyncAt === null || tick < desyncAt) desyncAt = tick;
  }

  function framesFor(tick: number): [InputFrame, InputFrame] | null {
    if (tick < delay) return [IDLE, IDLE];
    const own = local.get(tick - delay), other = remote.get(tick - delay);
    if (!own || !other) return null;
    return side === 0 ? [own, other] : [other, own];
  }

  function framesBetween(from: number, to: number): [InputFrame, InputFrame][] {
    const out: [InputFrame, InputFrame][] = [];
    for (let t = from; t < to; t++) {
      const frames = framesFor(t);
      if (!frames) throw new Error(`tick ${t} has no frames`);
      out.push([canonical(frames[0]), canonical(frames[1])]);
    }
    return out;
  }

  return {
    pushLocal(tick, frame) {
      if (local.has(tick)) return;
      localTick = Math.max(localTick, tick);
      const fresh = canonical(frame);
      const actual = lastLocal && equal(lastLocal, fresh) ? lastLocal : (lastLocal = Object.freeze(fresh));
      local.set(tick, actual);
      queue.push({ t: 'input', tick, frame: actual });
    },
    pushRemote(msg) {
      if ((msg.t === 'input' || msg.t === 'checksum') && msg.tick >= localTick + REMOTE_TICK_WINDOW) return;
      if (msg.t === 'input') {
        if (!moves && (msg.frame.crouch || msg.frame.dive)) return;
        if (!remote.has(msg.tick)) {
          const fresh = canonical(msg.frame);
          remote.set(msg.tick, lastRemote && equal(lastRemote, fresh) ? lastRemote : (lastRemote = Object.freeze(fresh)));
          remoteTicks.splice(upperBound(msg.tick), 0, msg.tick);
          while (remote.has(remoteNext)) remoteNext++;
        }
      } else if (msg.t === 'checksum' && !remoteSums.has(msg.tick)) {
        remoteSums.set(msg.tick, Object.freeze({ ...msg }));
        compare(msg.tick);
      }
    },
    inputsFor(tick) {
      if (desyncAt !== null) return null;
      const frames = framesFor(tick);
      waiting = frames === null;
      return frames;
    },
    predictedInputsFor(tick) {
      if (desyncAt !== null) return null;
      if (tick < delay) return [IDLE, IDLE];
      const at = tick - delay, own = local.get(at);
      if (!own) return null;
      let other = remote.get(at);
      if (!other) {
        const predecessor = remoteTicks[upperBound(at) - 1] ?? -1;
        other = { ...(remote.get(predecessor) ?? IDLE), jumpPressed: false };
      }
      return side === 0 ? [own, other] : [other, own];
    },
    executed(tick, checksum) {
      const frames = framesFor(tick);
      if (!frames) throw new Error(`tick ${tick} ran without its frames`);
      inputHash = frames.reduce(mixHash, inputHash);
      if ((tick + 1) % checksumEvery === 0) {
        const checkpoint: Checkpoint = { t: 'checksum', tick, sum: checksum(), inputs: inputHash >>> 0 };
        inputHash = FNV_OFFSET;
        localSums.set(tick, checkpoint);
        queue.push(checkpoint);
        compare(tick);
      }
      if (desyncAt === null && tick - (nextToVerify - checksumEvery) > MAX_VERIFY_LAG) desyncAt = nextToVerify;
    },
    resendFrom(tick, checkpointsFrom = tick) {
      const from = Math.max(tick, nextToVerify - checksumEvery + 1 - delay);
      for (let t = from; t < from + RESEND_WINDOW; t++) { const frame = local.get(t); if (frame) queue.push({ t: 'input', tick: t, frame }); }
      for (let t = checkpointsFrom; t < checkpointsFrom + RESEND_WINDOW; t++) { const sum = localSums.get(t); if (sum) queue.push(sum); }
    },
    framesThrough: ticks => framesBetween(0, ticks),
    framesBetween,
    past() {
      const run = (of: Map<number, InputFrame>): InputFrame[] => { const out: InputFrame[] = []; for (let f = of.get(0); f; f = of.get(out.length)) out.push(f); return out; };
      const own = run(local), other = run(remote);
      return { frames: side === 0 ? [own, other] : [other, own], verified: nextToVerify - checksumEvery };
    },
    restore({ frames, verified }) {
      const own = frames[side], other = frames[1 - side]!;
      own.forEach((f, t) => { local.set(t, Object.freeze(canonical(f))); });
      other.forEach((f, t) => { remote.set(t, Object.freeze(canonical(f))); remoteTicks.push(t); });
      localTick = Math.max(0, own.length - 1); remoteNext = other.length;
      nextToVerify = verified + checksumEvery;
    },
    outbox() {
      const out = queue;
      queue = [];
      return out;
    },
    get delay() { return delay; },
    get remoteNext() { return remoteNext; },
    get state() { return desyncAt !== null ? 'desync' : waiting ? 'waiting' : 'running'; },
    get desyncAt() { return desyncAt; },
    get verifiedThrough() { return nextToVerify - checksumEvery; },
  };
}
