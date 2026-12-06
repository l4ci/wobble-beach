import type { ProfileStats } from '../config/types';
import type { MatchState } from '../sim/types';
import { addObservedCounters } from './stats';

/** Observed simulation state; during `setend`, `score` is already included in `setScores`. */
export type RunningGame = Pick<MatchState, 'phase' | 'score' | 'setScores' | 'stats' | 'playSeconds'>;

/**
 * A copy of `st` with the running game's observed counters added, for the stats screen over a paused match. Pure: `st` is
 * never touched, nothing is saved or synced, no toast. Values that need the result (games, wins, losses, streaks, XP, gold,
 * win and final-score feats) stay as stored until `settleGame` runs at the game's end.
 */
export function previewRunningGame(st: ProfileStats, side: 0 | 1, g: RunningGame, pausedFrom: MatchState['phase'] | null): ProfileStats {
  const copy = structuredClone(st);
  // Unlike early-end payouts, the local preview knows the phase: equal scores alone do not prove a set break.
  const phase = g.phase === 'paused' ? pausedFrom : g.phase;
  const points = [0, 1].map(i => g.setScores.reduce((n, score) => n + score[i], 0) + (phase === 'setend' ? 0 : g.score[i])) as [number, number];
  addObservedCounters(copy, side, { points, stats: g.stats, playSeconds: g.playSeconds });
  return copy;
}
