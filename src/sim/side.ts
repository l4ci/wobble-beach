import type { Difficulty } from '../config/difficulty';
import type { MatchConfig, Side } from './types';

/** Gegenseite (Legacy: `1 - idx`), als Tupel-Index typisiert. */
export function opp(s: Side): Side { return s === 0 ? 1 : 0; }

/** Schwierigkeit des aktuellen Levels; ein ungültiges Level ist ein Konfigurationsfehler. */
export function difficultyOf(cfg: MatchConfig): Difficulty {
  const d = cfg.difficulty[cfg.level];
  if (!d) throw new Error(`Ungültiges Level ${cfg.level}`);
  return d;
}
