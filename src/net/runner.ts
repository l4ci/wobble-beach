import { checksumMatch } from '../sim/checksum';
import type { SimEvent } from '../sim/events';
import { stepMatch } from '../sim/match';
import type { SeededRng } from '../sim/rng';
import type { InputFrame, MatchConfig, MatchState } from '../sim/types';
import type { Channel } from './channel';
import { createClockAlign } from './clock-align';
import type { Lockstep } from './lockstep';
import type { ToPlaces } from './seats';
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
  channel: Channel;
  /** Who moves which wobble; default: the host the left one, the guest the right one. */
  toPlaces?: ToPlaces;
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
  /** Length of one tick; with `aligned` it is what the clock alignment (`clock-align.ts`) counts in. */
  tickMs?: number;
  /** The first tick waits this long: the host's half round trip, so both sides begin together. */
  startDelayMs?: number;
  /** Whether the leading side may run slower now; read on every `pace()`, so the server's switch works in a running match. Default: never. */
  aligned?: () => boolean;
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
  /**
   * Plays the past the lockstep took over (`Lockstep.restore`) and stands at `ticks`, the next tick this side samples. Everything
   * reports as in play (`onInputs`, `onEvents`); the checkpoints it makes are not sent, the other side has them or asks again.
   */
  replayPast(ticks: number): void;
  /** Presentation/transport count. Confirmation may lag by at most maxPredictionTicks. */
  readonly ticks: number;
  readonly confirmedTicks: number;
  readonly preview: MatchState;
  /** Positions before the last simulated tick of `preview`, or null before any step. */
  readonly previousPositions: PreviousPositions | null;
  netStats(): NetStats;
  recordFrame(at: number): void;
  /** Speed of this side's tick clock: 1, or a little less while this side leads the other. The caller's accumulator stretches its tick by it. */
  pace(): number;
  /** The channel runs over another link from now on: what was measured on the old one no longer counts. */
  relinked(): void;
  /** Ticks that ran `stepMatch`: the first `stepped` ticks are the ones a replay must play; frozen ticks (after the match was decided) are no part of it. */
  readonly stepped: number;
  /** `Lockstep.verifiedThrough`. */
  readonly verifiedThrough: number;
  dispose(): void;
}

export function createRunner({ match, cfg, rng, lockstep, channel, sampleLocal, onInputs, onEvents, onDesync, held, maxPredictionTicks = 8, now = () => 0, matchId = 0, tickMs = 1000 / 60, startDelayMs = 0, aligned = () => false, toPlaces = pair => pair }: RunnerOptions): Runner {
  if (!Number.isInteger(maxPredictionTicks) || maxPredictionTicks < 0 || maxPredictionTicks > 8) throw new RangeError('prediction limit');
  const clock = createClockAlign({ delay: lockstep.delay, tickMs, now }), startsAt = now() + startDelayMs;
  const diagnostics = createDiagnostics(channel, now, matchId, clock.answered);
  let next = 0;
  let confirmed = 0, maxProvisionalTicks = 0;
  let disposed = false;
  const prediction = createPrediction(match, cfg, rng, lockstep, toPlaces);
  prediction.rebuild(0, 0, false);
  let previousPositions: PreviousPositions | null = null;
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
    diagnostics.receive(msg);
    const remoteNext = lockstep.remoteNext;
    lockstep.pushRemote(msg);
    if (msg.t === 'input' && lockstep.remoteNext > remoteNext) clock.heard(msg.tick, next);   // a repeated input is no news of the other clock
    reportDesync();
  });

  // Once the match is decided the runner keeps exchanging frames and checksums tick by tick but no longer steps the sim,
  // so the final state is compared at the next checkpoint without drawing from `rng`.
  const isFrozen = (): boolean => match.phase === 'over';

  function confirm(limit = next, stop = held, send = flush): void {
    while (confirmed < limit && lockstep.state !== 'desync' && !stop?.()) {
      const inputs = lockstep.inputsFor(confirmed);
      if (!inputs) break;
      let events: SimEvent[] = [];
      if (!isFrozen()) {
        previousPositions = capturePositions(match);
        stepped++; events = stepMatch(match, cfg, toPlaces(inputs), rng);
      }
      const tick = confirmed++;
      onInputs?.(tick, inputs);
      lockstep.executed(tick, () => checksumMatch(match));
      onEvents?.(events, tick);
      send(); reportDesync();
    }
  }

  return {
    tick() {
      if (disposed || lockstep.state === 'desync') return false;
      if (held?.()) { diagnostics.hold(); clock.reset(); flush(); return false; }
      if (next === 0 && now() < startsAt) return false;
      const started = now(), before = confirmed;
      diagnostics.pulse();
      confirm();
      if (lockstep.desyncAt !== null) return false;
      if (maxPredictionTicks > 0 && next - confirmed >= maxPredictionTicks) {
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
      if (maxPredictionTicks === 0 && !lockstep.inputsFor(next)) return false;
      next++; sampled = false; clock.ticked();
      confirm();
      const rebuilt = next > confirmed ? prediction.rebuild(confirmed, next, isFrozen()) : prediction.reconcile();
      maxProvisionalTicks = Math.max(maxProvisionalTicks, prediction.bufferedTicks);
      diagnostics.work(confirmed - before, rebuilt.steps, rebuilt.corrections, now() - started, false);
      return true;
    },
    flush,
    confirmBuffered(stop = () => false) {
      if (disposed) return;
      confirm(Infinity, stop);
      next = Math.max(next, confirmed);
      if (next > confirmed) prediction.rebuild(confirmed, next, isFrozen()); else prediction.reconcile();
    },
    replayPast(ticks) {
      next = ticks;
      confirm(ticks, () => false, () => { lockstep.outbox(); });
      if (next > confirmed) prediction.rebuild(confirmed, next, isFrozen()); else prediction.reconcile();
    },
    recordFrame: diagnostics.frame,
    pace: () => (disposed || isFrozen() || !aligned() ? 1 : clock.pace()),
    relinked: clock.relinked,
    netStats: () => ({ ...diagnostics.snapshot(), ticks: next, confirmedTicks: confirmed, verifiedThrough: lockstep.verifiedThrough, remoteNext: lockstep.remoteNext,
      delay: lockstep.delay, maxPredictionTicks, predictedTicks: next - confirmed, provisionalTicks: prediction.bufferedTicks, maxProvisionalTicks }),
    get ticks() { return next; },
    get confirmedTicks() { return confirmed; },
    get preview() { return next === confirmed ? match : prediction.preview; },
    get previousPositions() { return next === confirmed ? previousPositions : prediction.previousPositions; },
    get stepped() { return stepped; },
    get verifiedThrough() { return lockstep.verifiedThrough; },
    dispose() { disposed = true; unsubscribe(); diagnostics.dispose(); },
  };
}
