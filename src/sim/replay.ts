import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { newMatchState, restartMatch, stepMatch } from './match';
import { seededRng, type Rng } from './rng';
import type { InputFrame, MatchConfig, MatchState, Side } from './types';

export interface ReplayRules extends R.RuleInputs { level?: number; ballR?: number; maxTouches?: number }

/** A match as data: everything `replayMatch` needs to reproduce it bit for bit. */
export interface InputLog {
  seed: number;
  /** Scene frame at match start; local rematches retain the running scene clock. */
  initialFrame?: number;
  rules: ReplayRules;
  frames: ReadonlyArray<readonly [InputFrame, InputFrame]>;
}

/** Same derivation as `matchConfig()` in game/session.ts: effective rules live, ballR/maxTouches as given. */
export function configFromRules(r: ReplayRules, names: [string, string] = ['P1', 'P2']): MatchConfig {
  const isBot = (i: number) => r.mode === 'bots' || (r.mode === 'bot' && i === 1);
  return {
    mode: r.mode, level: r.level ?? 1,
    setBreakTicks: R.setBreakTicks(r), targetScore: R.effTarget(r), sets: R.effSets(r), deuce: R.effDeuce(r), gravityK: R.gravK(r),
    ballR: r.ballR ?? R.effBallR(r), maxTouches: r.maxTouches ?? R.effMaxTouches(r),
    isBot: [isBot(0), isBot(1)], difficulty: DIFF, names,
  };
}

function startReplay(log: InputLog): { m: MatchState; cfg: MatchConfig; rng: Rng } {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(log.seed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  m.frame = log.initialFrame ?? 0;
  restartMatch(m, cfg, rng);
  return { m, cfg, rng };
}

/** Plays the first `upTo` frames of `log` from a fresh match. */
export function replayMatch(log: InputLog, upTo: number = log.frames.length): MatchState {
  const { m, cfg, rng } = startReplay(log);
  for (const frame of log.frames.slice(0, upTo)) stepMatch(m, cfg, frame, rng);
  return m;
}

/** A log played up to its first `gameOver`: the state of that tick, the frames consumed and the winner; `winner` is null when the log ends first. */
export interface ReplayFinish { state: MatchState; ticks: number; winner: Side | null }

/** Plays `log` until the first game over and stops in that tick; frames after it are never stepped. */
export function replayToFinish(log: InputLog): ReplayFinish {
  const { m, cfg, rng } = startReplay(log);
  let ticks = 0;
  for (const frame of log.frames) {
    ticks++;
    const over = stepMatch(m, cfg, frame, rng).find(e => e.kind === 'gameOver');
    if (over) return { state: m, ticks, winner: over.winner };
  }
  return { state: m, ticks, winner: null };
}
