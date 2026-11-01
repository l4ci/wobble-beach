import type { InputFrame, Side } from '../sim/types';
import type { NetMsg } from './protocol';

/** What both sides play for the ticks before the first sampled frame arrives. */
export const IDLE_FRAME: InputFrame = Object.freeze({ left: false, right: false, axis: 0, jump: false, jumpPressed: false, dragX: null });

export type LockstepState = 'running' | 'waiting' | 'desync';

export interface LockstepOptions {
  side: Side;
  /** Ticks between sampling a frame and running it. Fixed for the match. */
  delay: number;
  /** Detection takes up to `checksumEvery` + `delay` + the channel's latency in ticks: keep the sum within 60. */
  checksumEvery: number;
}

/** Transport-independent lockstep for one side: the frame sampled at tick t runs at t + delay, on both sides. */
export interface Lockstep {
  /** Records the frame sampled at `tick` and queues it for the other side. A second push for a tick is ignored. */
  pushLocal(tick: number, frame: InputFrame): void;
  /** Takes any message off the channel, in any order, any number of times: the first frame of a tick stands. */
  pushRemote(msg: NetMsg): void;
  /** Both frames for running `tick`, side 0 first; null while one is missing and after a desync. */
  inputsFor(tick: number): [InputFrame, InputFrame] | null;
  /** Tick `tick` has run. `checksum` is called only when this tick is due for a comparison. */
  executed(tick: number, checksum: () => number): void;
  /** Drains what is to be sent. */
  outbox(): NetMsg[];
  readonly state: LockstepState;
  /** The earliest tick both sides ran and disagree on. */
  readonly desyncAt: number | null;
}

export function createLockstep({ side, delay, checksumEvery }: LockstepOptions): Lockstep {
  if (!Number.isInteger(delay) || delay < 0) throw new RangeError(`delay ${delay}`);
  if (!Number.isInteger(checksumEvery) || checksumEvery < 1) throw new RangeError(`checksumEvery ${checksumEvery}`);

  const local = new Map<number, InputFrame>();
  const remote = new Map<number, InputFrame>();
  const localSums = new Map<number, number>();
  const remoteSums = new Map<number, number>();
  let queue: NetMsg[] = [];
  let waiting = false;
  let desyncAt: number | null = null;

  function compare(tick: number): void {
    const own = localSums.get(tick), other = remoteSums.get(tick);
    if (own === undefined || other === undefined || own === other) return;
    if (desyncAt === null || tick < desyncAt) desyncAt = tick;
  }

  return {
    pushLocal(tick, frame) {
      if (local.has(tick)) return;
      local.set(tick, frame);
      queue.push({ t: 'input', tick, frame });
    },
    pushRemote(msg) {
      if (msg.t === 'input') {
        if (!remote.has(msg.tick)) remote.set(msg.tick, msg.frame);
      } else if (msg.t === 'checksum' && !remoteSums.has(msg.tick)) {
        remoteSums.set(msg.tick, msg.sum);
        compare(msg.tick);
      }
    },
    inputsFor(tick) {
      if (desyncAt !== null) return null;
      if (tick < delay) { waiting = false; return [IDLE_FRAME, IDLE_FRAME]; }
      const own = local.get(tick - delay), other = remote.get(tick - delay);
      waiting = own === undefined || other === undefined;
      if (own === undefined || other === undefined) return null;
      return side === 0 ? [own, other] : [other, own];
    },
    executed(tick, checksum) {
      if ((tick + 1) % checksumEvery !== 0) return;
      const sum = checksum();
      localSums.set(tick, sum);
      queue.push({ t: 'checksum', tick, sum });
      compare(tick);
    },
    outbox() {
      const out = queue;
      queue = [];
      return out;
    },
    get state() { return desyncAt !== null ? 'desync' : waiting ? 'waiting' : 'running'; },
    get desyncAt() { return desyncAt; },
  };
}
