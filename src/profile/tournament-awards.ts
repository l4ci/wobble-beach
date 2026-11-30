import { podiumCounts } from '../config/rules';
import { podium } from '../tournament/bracket';
import type { Tournament } from '../tournament/model';
import { tournamentAward, type Award } from './economy';

// Apart from economy.ts so the canonical match boundary (#1078) does not pull the bracket code into the server's stricter typecheck.

/**
 * The player whose first place pays and counts as a tournament win: null while the run is on, and for a run whose rules pay no
 * podium (#1667 D1, `podiumCounts`).
 */
export function podiumFirst(tour: Tournament): number | null {
  return tour.stage === 'done' && podiumCounts(tour.rules) ? podium(tour).first : null;
}

/** Gutschrift je Turnierteilnehmer (Index = `tour.players`); nichts, solange das Turnier läuft oder sein Podium nicht zählt. */
export function tournamentAwards(tour: Tournament): Award[] {
  const first = podiumFirst(tour);
  return tour.players.map((_, i) => tournamentAward(first === i ? 1 : 0));
}
