import type { ProfileStats } from '../config/types';
import { addObservedCounters, type AfkRecord } from './stats';

/** What a running game has shown so far for one side; `points` counts the finished sets plus the open one. */
export type RunningGame = Pick<AfkRecord, 'points' | 'stats' | 'playSeconds'>;

/**
 * A copy of `st` with the running game's observed counters added, for the stats screen over a paused match. Pure: `st` is
 * never touched, nothing is saved or synced, no toast. Values that need the result (games, wins, losses, streaks, XP, gold,
 * win and final-score feats) stay as stored until `settleGame` runs at the game's end.
 */
export function previewRunningGame(st: ProfileStats, side: 0 | 1, g: RunningGame): ProfileStats {
  const copy = structuredClone(st);
  addObservedCounters(copy, side, g);
  return copy;
}
