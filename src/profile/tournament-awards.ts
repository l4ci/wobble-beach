import { podium } from '../tournament/bracket';
import type { Tournament } from '../tournament/model';
import { tournamentAward, type Award } from './economy';

// Apart from economy.ts so the canonical match boundary (#1078) does not pull the bracket code into the server's stricter typecheck.

/** Gutschrift je Turnierteilnehmer (Index = `tour.players`); nichts, solange das Turnier läuft. */
export function tournamentAwards(tour: Tournament): Award[] {
  const first = tour.stage === 'done' ? podium(tour).first : null;
  return tour.players.map((_, i) => tournamentAward(first === i ? 1 : 0));
}
