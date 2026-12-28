import { CATCHUP_MAX, CATCHUP_STEP, RALLY_MAX, RALLY_STEP } from '../config/constants';
import type { Difficulty } from '../config/difficulty';
import { NO_RUN, type RunConfig } from '../config/run-bonuses';
import type { MatchConfig, Side } from './types';

/** Opposite side (legacy: `1 - idx`), typed as a tuple index. */
export function opp(s: Side): Side { return s === 0 ? 1 : 0; }

/** Run speed factor of side `idx` under catch-up (#1696): 1 while it does not lead in the running set. */
export function catchUpFactor(score: readonly [number, number], idx: Side): number {
  return 1 - Math.min(CATCHUP_MAX, CATCHUP_STEP * Math.max(0, score[idx] - score[opp(idx)]));
}

/** Speed factor of the hit that is touch number `touches` of a rally under speed-up rally (#1697): 1 for the first, at most `RALLY_MAX`. */
export function rallyFactor(touches: number): number {
  return Math.min(RALLY_MAX, 1 + RALLY_STEP * Math.max(0, touches - 1));
}

/** The Bonus Run part of a match (#2976); neutral values in every other match. */
export const runOf = (cfg: MatchConfig): RunConfig => cfg.run ?? NO_RUN;
/** Body size factor of side `idx`. */
export const sizeOf = (cfg: MatchConfig, idx: Side): number => cfg.blobK * runOf(cfg).size[idx];
/** Touches side `idx` may play in a row. */
export const touchLimit = (cfg: MatchConfig, idx: Side): number => cfg.maxTouches + runOf(cfg).touches[idx];

/** Difficulty of side `idx`: the rival's row in a Bonus Run, else the current level; an invalid level is a configuration error. */
export function difficultyOf(cfg: MatchConfig, idx: Side): Difficulty {
  const { rival } = runOf(cfg);
  if (rival && idx === 1) return rival;
  const d = cfg.difficulty[cfg.level];
  if (!d) throw new Error(`Invalid level ${cfg.level}`);
  return d;
}
