import { DIFF } from '../config/difficulty';
import * as R from '../config/rules';
import { newMatchState, restartMatch, stepMatch } from './match';
import { seededRng } from './rng';
import type { InputFrame, MatchConfig, MatchState } from './types';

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

/** Plays the first `upTo` frames of `log` from a fresh match. */
export function replayMatch(log: InputLog, upTo: number = log.frames.length): MatchState {
  const cfg = configFromRules(log.rules);
  const rng = seededRng(log.seed);
  const m = newMatchState([['#ff7a1a', '#ffb066'], ['#2f8cff', '#8ac2ff']], ['P1', 'P2']);
  m.frame = log.initialFrame ?? 0;
  restartMatch(m, cfg, rng);
  for (const frame of log.frames.slice(0, upTo)) stepMatch(m, cfg, frame, rng);
  return m;
}
