import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import { stepMatch } from '../sim/match';
import type { Rng } from '../sim/rng';
import type { InputFrame, MatchConfig, MatchState } from '../sim/types';
import type { Channel } from './channel';
import type { Lockstep } from './lockstep';

export interface RunnerOptions {
  /** Started with `restartMatch` on `rng`. */
  match: MatchState;
  cfg: MatchConfig;
  /**
   * Seeded with the same seed on both sides, or the first draw desyncs them. The runner only ever steps forward
   * (fixed delay), so nothing rewinds this rng. Rollback would: its snapshot must then hold `SeededRng.state()`
   * next to the `MatchSnapshot`, because `restoreMatch` does not.
   */
  rng: Rng;
  lockstep: Lockstep;
  channel: Channel;
  /** Called once per tick and never while waiting, so a `jumpPressed` edge stays in the sampler until it can go out. */
  sampleLocal: (tick: number) => InputFrame;
  /** Called with the events of every executed tick, in order. */
  onEvents?: (events: SimEvent[]) => void;
  /** Called once, with `lockstep.desyncAt`. */
  onDesync: (tick: number) => void;
  /**
   * True once the match is decided: the runner then keeps exchanging frames and checksums tick by tick but no longer
   * steps the sim, so the final state is compared at the next checkpoint without drawing from `rng`.
   */
  frozen?: () => boolean;
  /** True while this side must not sample or run (pause, lost link): nothing is sampled, so the other side waits in the lockstep. */
  held?: () => boolean;
}

/** Drives `stepMatch` for one side. */
export interface Runner {
  /** One attempt at the next tick; false = nothing ran, waiting for the other side, held or stopped by a desync. */
  tick(): boolean;
  /** Sends what the lockstep has queued (a resend) without waiting for the next tick. */
  flush(): void;
  /** Ticks run so far, frozen ones included. */
  readonly ticks: number;
  /** Ticks that ran `stepMatch`: the first `stepped` ticks are the ones a replay must play; frozen ticks (after the match was decided) are no part of it. */
  readonly stepped: number;
  /** `Lockstep.verifiedThrough`. */
  readonly verifiedThrough: number;
  dispose(): void;
}

export function createRunner({ match, cfg, rng, lockstep, channel, sampleLocal, onEvents, onDesync, frozen, held }: RunnerOptions): Runner {
  let next = 0;
  let stepped = 0;
  let sampled = false;
  let reported = false;

  function flush(): void {
    for (const msg of lockstep.outbox()) channel.send(msg);
  }
  function reportDesync(): void {
    if (reported || lockstep.desyncAt === null) return;
    reported = true;
    onDesync(lockstep.desyncAt);
  }

  const unsubscribe = channel.onMessage(msg => {
    lockstep.pushRemote(msg);
    reportDesync();
  });

  return {
    tick() {
      if (lockstep.state === 'desync') return false;
      if (held?.()) { flush(); return false; }
      if (!sampled) {
        lockstep.pushLocal(next, sampleLocal(next));
        sampled = true;
        flush();
      }
      const inputs = lockstep.inputsFor(next);
      if (!inputs) return false;
      const events = frozen?.() ? [] : (stepped++, stepMatch(match, cfg, inputs, rng));
      lockstep.executed(next, () => checksumMatch(match));
      next++;
      sampled = false;
      onEvents?.(events);
      flush();   // also on a desync: the other side still needs this checksum to find out
      reportDesync();
      return true;
    },
    flush,
    get ticks() { return next; },
    get stepped() { return stepped; },
    get verifiedThrough() { return lockstep.verifiedThrough; },
    dispose: unsubscribe,
  };
}
