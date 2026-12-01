import { CATCHUP_MAX, CATCHUP_STEP, RALLY_MAX, RALLY_STEP } from '../config/constants';
import type { Difficulty } from '../config/difficulty';
import type { MatchConfig, Side } from './types';

/** Gegenseite (Legacy: `1 - idx`), als Tupel-Index typisiert. */
export function opp(s: Side): Side { return s === 0 ? 1 : 0; }

/** Run speed factor of side `idx` under catch-up (#1696): 1 while it does not lead in the running set. */
export function catchUpFactor(score: readonly [number, number], idx: Side): number {
  return 1 - Math.min(CATCHUP_MAX, CATCHUP_STEP * Math.max(0, score[idx] - score[opp(idx)]));
}

/** Speed factor of the hit that is touch number `touches` of a rally under speed-up rally (#1697): 1 for the first, at most `RALLY_MAX`. */
export function rallyFactor(touches: number): number {
  return Math.min(RALLY_MAX, 1 + RALLY_STEP * Math.max(0, touches - 1));
}

/** Schwierigkeit des aktuellen Levels; ein ungültiges Level ist ein Konfigurationsfehler. */
export function difficultyOf(cfg: MatchConfig): Difficulty {
  const d = cfg.difficulty[cfg.level];
  if (!d) throw new Error(`Ungültiges Level ${cfg.level}`);
  return d;
}
