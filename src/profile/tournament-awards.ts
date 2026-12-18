import { PODIUM_MIN_WINS, podiumCounts } from '../config/rules';
import { podium } from '../tournament/bracket';
import type { Tournament } from '../tournament/model';
import { tournamentAward, type Award } from './economy';

// Apart from economy.ts so the canonical match boundary (#1078) does not pull the bracket code into the server's stricter typecheck.

/**
 * The player whose first place pays and counts as a tournament win: null while the run is on, and for a run whose rules pay no
 * podium (#1667 D1, `podiumCounts`), and for a champion whose wins were mostly give-ups: where a give-up ended any of its wins, it
 * needs `PODIUM_MIN_WINS` matches won at the end (#2410, as the server counts them). A match is a win of the champion when it has two
 * players (a bye is none) and the champion won it.
 */
export function podiumFirst(tour: Tournament): number | null {
  if (tour.stage !== 'done' || !podiumCounts(tour.rules)) return null;
  const first = podium(tour).first;
  if (first === null) return null;
  const wins = tour.order.filter(m => m.done && m.winner === first && m.a !== null && m.b !== null);
  return wins.some(m => m.givenUp) && wins.filter(m => !m.givenUp).length < PODIUM_MIN_WINS ? null : first;
}

/** Credit per tournament player (index = `tour.players`); nothing while the tournament runs or its podium does not count. */
export function tournamentAwards(tour: Tournament): Award[] {
  const first = podiumFirst(tour);
  return tour.players.map((_, i) => tournamentAward(first === i ? 1 : 0));
}
