import type { TournamentRegistration } from '@wobble/shared/protocol';
import { podiumFirst } from '../profile/tournament-awards';
import type { Tournament } from '../tournament/model';

/**
 * The podium registration of a finished local tournament (#1346 AC-7): the winner's profile and the matches it played, each
 * with the ticket it played on, in play order (the final, or the decider after a grand final, last). Null while the tournament
 * runs, when the winner has no profile, when any match it played has no ticket (a match without a verified log cannot count), when
 * the run's rules pay no podium (#1667 D1: the server would refuse it), or when fewer than `PODIUM_MIN_WINS` matches
 * were won at the end, give-up wins not counted (#2410, #2655: the server would refuse it).
 * `tour.order` lists the bracket in dependency order and holds the grand final and the decider, so a player's own matches
 * appear in it in the order they were played. A bye is no match: it has no second player.
 */
export function podiumClaim(tour: Tournament): TournamentRegistration | null {
  if (tour.rounds.length === 0) return null;
  const first = podiumFirst(tour);
  const profileId = first === null ? null : tour.players[first]?.profileId ?? null;
  if (first === null || !profileId || !tour.bracketId) return null;
  const matches: TournamentRegistration['matches'] = [];
  for (const m of tour.order) {
    if (!m.done || m.a === null || m.b === null || (m.a !== first && m.b !== first)) continue;
    if (!m.ticketId) return null;
    matches.push({ ticketId: m.ticketId, winnerSide: m.winner === m.a ? 0 : 1 });
  }
  return matches.length > 0 ? { profileId, bracketId: tour.bracketId, matches } : null;
}
