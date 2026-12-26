import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import { stepMatch } from '../sim/match';
import type { SeededRng } from '../sim/rng';
import type { InputFrame, MatchConfig, MatchState } from '../sim/types';
import type { Channel } from './channel';
import type { Lockstep } from './lockstep';
import type { InputBatch } from './input-batch';
import { createDiagnostics, type NetStats } from './diagnostics';
import { capturePositions, createPrediction, type PreviousPositions } from './prediction';

export interface RunnerOptions {
  /** Started with `restartMatch` on `rng`. */
  match: MatchState;
  cfg: MatchConfig;
  /** Canonical RNG; preview restores its own RNG from this state. */
  rng: SeededRng;
  /** Zero is useful for strict lockstep baselines; production negotiates eight. */
  maxPredictionTicks?: number;
  now?: () => number;
  matchId?: number;
  lockstep: Lockstep;
  /** With `flush` when it holds frames back (`input-batch.ts`): called whenever this side stops sampling. */
  channel: Channel & Partial<InputBatch>;
  /** Called once per tick and never while waiting, so a `jumpPressed` edge stays in the sampler until it can go out. */
  sampleLocal: (tick: number) => InputFrame;
  /** Called once per confirmed tick, in order, with both sides' real (never predicted) frames: what the AFK clock watches. Must not sample. */
  onInputs?: (tick: number, inputs: readonly [InputFrame, InputFrame]) => void;
  /** Called with the events of every executed tick, in order. */
  onEvents?: (events: SimEvent[], confirmedTick: number) => void;
  /** Called once, with `lockstep.desyncAt`. */
  onDesync: (tick: number) => void;
  /** True while this side must not sample or run (pause, lost link): nothing is sampled, so the other side waits in the lockstep. */
  held?: () => boolean;
}

/** Drives `stepMatch` for one side. */
export interface Runner {
  /** One attempt at the next tick; false = nothing ran, waiting for the other side, held or stopped by a desync. */
  tick(): boolean;
  /** Sends what the lockstep has queued (a resend) without waiting for the next tick. */
  flush(): void;
  /**
   * Runs every tick whose real inputs of both sides are here, also past `ticks` (up to the input delay): the other side may
   * have run them too. Ignores `held`; `stop` ends it earlier. Only for a match that ends now: the skipped ticks were never sampled.
   */
  confirmBuffered(stop?: () => boolean): void;
  /** Presentation/transport count. Confirmation may lag by at most maxPredictionTicks. */
  readonly ticks: number;
  readonly confirmedTicks: number;
  /** The next tick may be the last one before this side has to wait for the other. */
  readonly nearLimit: boolean;
  readonly preview: MatchState;
  /** Positions before the last simulated tick of `preview`, or null before any step. */
  readonly previousPositions: PreviousPositions | null;
  netStats(): NetStats;
  recordFrame(at: number): void;
  /** Ticks that ran `stepMatch`: the first `stepped` ticks are the ones a replay must play; frozen ticks (after the match was decided) are no part of it. */
  readonly stepped: number;
  /** `Lockstep.verifiedThrough`. */
  readonly verifiedThrough: number;
  dispose(): void;
}

export function createRunner({ match, cfg, rng, lockstep, channel, sampleLocal, onInputs, onEvents, onDesync, held, maxPredictionTicks = 8, now = () => 0, matchId = 0 }: RunnerOptions): Runner {
  if (!Number.isInteger(maxPredictionTicks) || maxPredictionTicks < 0 || maxPredictionTicks > 8) throw new RangeError('prediction limit');
  const diagnostics = createDiagnostics(channel, now, matchId);
  let next = 0;
  let confirmed = 0, maxProvisionalTicks = 0;
  let disposed = false;
  const prediction = createPrediction(match, cfg, rng, lockstep);
  prediction.rebuild(0, 0, false);
  let previousPositions: PreviousPositions | null = null;
  let stepped = 0;
  let sampled = false;
  let reported = false;

  function flush(): void {
    for (const msg of lockstep.outbox()) channel.send(msg);
  }
  function release(): void { flush(); channel.flush?.(); }
  function reportDesync(): void {
    if (reported || lockstep.desyncAt === null) return;
    reported = true;
    release();   // the other side needs this checkpoint to see the desync too
    onDesync(lockstep.desyncAt);
  }

  const unsubscribe = channel.onMessage(msg => {
    diagnostics.receive(msg);
    lockstep.pushRemote(msg);
    reportDesync();
  });

  // Once the match is decided the runner keeps exchanging frames and checksums tick by tick but no longer steps the sim,
  // so the final state is compared at the next checkpoint without drawing from `rng`.
  const isFrozen = (): boolean => match.phase === 'over';

  function confirm(limit = next, stop = held): void {
    while (confirmed < limit && lockstep.state !== 'desync' && !stop?.()) {
      const inputs = lockstep.inputsFor(confirmed);
      if (!inputs) break;
      let events: SimEvent[] = [];
      if (!isFrozen()) {
        previousPositions = capturePositions(match);
        stepped++; events = stepMatch(match, cfg, inputs, rng);
      }
      const tick = confirmed++;
      onInputs?.(tick, inputs);
      lockstep.executed(tick, () => checksumMatch(match));
      onEvents?.(events, tick);
      flush(); reportDesync();
    }
  }

  return {
    tick() {
      if (disposed || lockstep.state === 'desync') return false;
      if (held?.()) { diagnostics.hold(); release(); return false; }
      const started = now(), before = confirmed;
      diagnostics.pulse();
      confirm();
      if (lockstep.desyncAt !== null) return false;
      if (maxPredictionTicks > 0 && next - confirmed >= maxPredictionTicks) {
        release();   // the other side may be waiting for exactly these frames
        const rebuilt = prediction.rebuild(confirmed, next, isFrozen());
        maxProvisionalTicks = Math.max(maxProvisionalTicks, prediction.bufferedTicks);
        diagnostics.work(confirmed - before, rebuilt.steps, rebuilt.corrections, now() - started, true);
        return false;
      }
      if (!sampled) {
        lockstep.pushLocal(next, sampleLocal(next));
        sampled = true; flush();
      }
      // Baseline mode retains lockstep's sampling-before-wait semantics.
      if (maxPredictionTicks === 0 && !lockstep.inputsFor(next)) { release(); return false; }
      next++; sampled = false;
      confirm();
      const rebuilt = next > confirmed ? prediction.rebuild(confirmed, next, isFrozen()) : prediction.reconcile();
      maxProvisionalTicks = Math.max(maxProvisionalTicks, prediction.bufferedTicks);
      diagnostics.work(confirmed - before, rebuilt.steps, rebuilt.corrections, now() - started, false);
      return true;
    },
    flush: release,
    confirmBuffered(stop = () => false) {
      if (disposed) return;
      confirm(Infinity, stop);
      next = Math.max(next, confirmed);
      if (next > confirmed) prediction.rebuild(confirmed, next, isFrozen()); else prediction.reconcile();
    },
    recordFrame: diagnostics.frame,
    netStats: () => ({ ...diagnostics.snapshot(), ticks: next, confirmedTicks: confirmed, verifiedThrough: lockstep.verifiedThrough, remoteNext: lockstep.remoteNext,
      delay: lockstep.delay, maxPredictionTicks, predictedTicks: next - confirmed, provisionalTicks: prediction.bufferedTicks, maxProvisionalTicks }),
    get ticks() { return next; },
    get confirmedTicks() { return confirmed; },
    get nearLimit() { return next - confirmed >= maxPredictionTicks - 1; },
    get preview() { return next === confirmed ? match : prediction.preview; },
    get previousPositions() { return next === confirmed ? previousPositions : prediction.previousPositions; },
    get stepped() { return stepped; },
    get verifiedThrough() { return lockstep.verifiedThrough; },
    dispose() { disposed = true; unsubscribe(); diagnostics.dispose(); },
  };
}
