import { int, isObj, lit, list, str, type Check } from './check';

/**
 * The tournament podium (#1346 T6, AC-7). A signed-in player who wins a local tournament registers the matches the winning
 * profile played, in play order, the final last. The server books the podium award (source `tournament`) once, and only when
 * every listed match is a settled `tournament` ticket of the account with that profile on a seat, each `winnerSide` agrees with
 * the verified result, the profile won the final, and no listed ticket belongs to another registration. Shadow like every
 * booking until the cutover (#1347).
 *
 * The bracket is the server's (#1497): the client opens it (`TournamentBracketRequest`) before the first match, every tournament
 * ticket names it, and it pays once. A registration lists the tickets of one bracket in play order and must hold a complete winner
 * path of that bracket's format and size (`winnerPathFits`), so a single won ticket, or a bracket split over several
 * registrations, cannot book the podium.
 */
export interface TournamentRegistration { profileId: string; bracketId: string; matches: TournamentMatchClaim[] }
/** `single` or `double` elimination, as the local tournament plays it. */
export type TournamentFormat = 'single' | 'double';
/** Players of a tournament the setup screen allows (it needs 3) and the server stores. */
export const TOURNAMENT_PLAYERS_MIN = 3;
export const TOURNAMENT_PLAYERS_MAX = 64;
/** `POST /account/tournaments/brackets`: a bracket of `players` entrants. The reply carries the id every ticket of the run names. */
export interface TournamentBracketRequest { format: TournamentFormat; players: number }
export interface TournamentBracket { bracketId: string; format: TournamentFormat; players: number }
export interface TournamentMatchClaim { ticketId: string; winnerSide: 0 | 1 }
/**
 * `booked`: the award is in the ledger now. `already`: this registration was booked before (the same final ticket); nothing new.
 * Refusals are errors: `400 invalid-registration` (shape), `400 unknown-profile`, `409 unsettled` (a ticket is still open: send
 * again later), `422 refused` (foreign, other mode, other profile or bracket, a disagreeing winner, the final lost, a path that
 * cannot be a winner's path of the bracket, a bracket already paid to another claim: no later try changes it).
 */
export interface TournamentRegistrationReply { status: 'booked' | 'already' }

/** Matches per registration: far more than the winner of the largest double-elimination bracket plays. */
export const TOURNAMENT_MATCHES_MAX = 32;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const id: Check<string> = (v): v is string => str(1, 64)(v) && ID.test(v);
const claim: Check<TournamentMatchClaim> = (v): v is TournamentMatchClaim =>
  isObj(v) && Object.keys(v).length === 2 && id(v.ticketId) && int(0, 1)(v.winnerSide);

const format: Check<TournamentFormat> = lit('single', 'double');
export const isTournamentBracketRequest: Check<TournamentBracketRequest> = (v): v is TournamentBracketRequest =>
  isObj(v) && Object.keys(v).length === 2 && format(v.format) && int(TOURNAMENT_PLAYERS_MIN, TOURNAMENT_PLAYERS_MAX)(v.players);
export const isTournamentBracket: Check<TournamentBracket> = (v): v is TournamentBracket =>
  isObj(v) && Object.keys(v).length === 3 && id(v.bracketId) && format(v.format) && int(TOURNAMENT_PLAYERS_MIN, TOURNAMENT_PLAYERS_MAX)(v.players);
/** A bracket id as the ticket request names it (`MatchTicketRequest.bracketId`): the shape of a ticket id. */
export const isBracketId: Check<string> = id;

export const isTournamentRegistration: Check<TournamentRegistration> = (v): v is TournamentRegistration =>
  isObj(v) && Object.keys(v).length === 3 && id(v.profileId) && id(v.bracketId) && list(claim, TOURNAMENT_MATCHES_MAX)(v.matches) && v.matches.length >= 1
  && new Set(v.matches.map(m => m.ticketId)).size === v.matches.length;
export const isTournamentRegistrationReply: Check<TournamentRegistrationReply> = (v): v is TournamentRegistrationReply =>
  isObj(v) && lit('booked', 'already')(v.status);

/**
 * Whether a winner's path of a bracket can be played in a bracket of `format` and `players` entrants. `lost[i]` says the champion
 * lost the i-th match it played (play order, byes are no match). With `k = ceil(log2(players))` rounds and `bye` when the field is
 * no power of two (the byes are all in the first winners round, so the champion plays one match less at most):
 * single elimination has no loss and `k - bye` to `k` wins (the third-place match is never the champion's); double elimination
 * ends with a win (the grand final or the decider), has at most one loss (a second one eliminates), and `k + 1 - bye` matches
 * (every winners round and the grand final) up to `2k + 1` (a first-round loser: `2k - 2` losers-bracket matches, then the grand
 * final and the decider). The bounds are pinned against real brackets in `tests/unit/tournament/winner-path.test.ts`: every
 * path of every bracket fits, and both bounds are met, except that a double bracket of 2^j + 1 players never reaches `2k + 1`
 * (the rule accepts one match more than any bracket plays there).
 */
export function winnerPathFits(format: TournamentFormat, players: number, lost: readonly boolean[]): boolean {
  if (!Number.isInteger(players) || players < TOURNAMENT_PLAYERS_MIN || players > TOURNAMENT_PLAYERS_MAX) return false;
  let k = 0;
  while (2 ** k < players) k++;
  const bye = players < 2 ** k ? 1 : 0, count = lost.length, losses = lost.filter(Boolean).length;
  if (format === 'single') return losses === 0 && count >= k - bye && count <= k;
  return count > 0 && !lost[count - 1] && losses <= 1 && count >= k + 1 - bye && count <= 2 * k + 1;
}
