import type { MatchStats } from '../sim/types';
import { nextMatch, resolveBracket } from './bracket';
import type { Tournament } from './model';

export interface MatchResult {
  /** 0 = side a of the current match won, 1 = side b. */
  winIdx: 0 | 1;
  score: [number, number];
  sets: [number, number];
  /** Best-of-N sets setting; > 1 shows set score in the result text. */
  setsMode: number;
  stats: MatchStats;
}

/**
 * Records the finished current match, updates player stats, resolves the bracket.
 * Sets `stage = 'done'` when no match remains; profile bookkeeping is the caller's job.
 */
export function tourRecord(tour: Tournament, r: MatchResult): void {
  const m = tour.cur!.m, ids = [m.a, m.b] as number[];
  m.winner = ids[r.winIdx]; m.done = true;
  m.score = r.setsMode > 1 ? `${r.sets[0]}:${r.sets[1]} (${r.score[0]}:${r.score[1]})` : `${r.score[0]}:${r.score[1]}`;
  ids.forEach((pid, i) => {
    const st = tour.players[pid].stats;
    st.games++; if (i === r.winIdx) st.wins++;
    st.points += r.score[i]; st.touches += r.stats.touches[i]; st.smashes += r.stats.smashes[i]; st.faults += r.stats.faults[i];
  });
  tour.lastResult = { m, winner: ids[r.winIdx], loser: ids[1 - r.winIdx] };
  resolveBracket(tour);
  if (!nextMatch(tour)) tour.stage = 'done';
}
