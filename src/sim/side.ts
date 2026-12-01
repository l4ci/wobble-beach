import { CATCHUP_MAX, CATCHUP_STEP } from '../config/constants';
import type { Difficulty } from '../config/difficulty';
import type { MatchConfig, Side } from './types';

/** Gegenseite (Legacy: `1 - idx`), als Tupel-Index typisiert. */
export function opp(s: Side): Side { return s === 0 ? 1 : 0; }

/** Run speed factor of side `idx` under catch-up (#1696): 1 while it does not lead in the running set. */
export function catchUpFactor(score: readonly [number, number], idx: Side): number {
  return 1 - Math.min(CATCHUP_MAX, CATCHUP_STEP * Math.max(0, score[idx] - score[opp(idx)]));
}

/** Schwierigkeit des aktuellen Levels; ein ungültiges Level ist ein Konfigurationsfehler. */
export function difficultyOf(cfg: MatchConfig): Difficulty {
  const d = cfg.difficulty[cfg.level];
  if (!d) throw new Error(`Ungültiges Level ${cfg.level}`);
  return d;
}
