import { int, isObj, lit, list, str, type Check } from './check';

/**
 * The tournament podium (#1346 T6, AC-7). A signed-in player who wins a local tournament registers the matches the winning
 * profile played, in play order, the final last. The server books the podium award (source `tournament`) once, and only when
 * every listed match is a settled `tournament` ticket of the account with that profile on a seat, each `winnerSide` agrees with
 * the verified result, the profile won the final, and no listed ticket belongs to another registration. Shadow like every
 * booking until the cutover (#1347).
 */
export interface TournamentRegistration { profileId: string; matches: TournamentMatchClaim[] }
export interface TournamentMatchClaim { ticketId: string; winnerSide: 0 | 1 }
/**
 * `booked`: the award is in the ledger now. `already`: this registration was booked before (the same final ticket); nothing new.
 * Refusals are errors: `400 invalid-registration` (shape), `400 unknown-profile`, `409 unsettled` (a ticket is still open: send
 * again later), `422 refused` (foreign, other mode, other profile, a disagreeing winner, the final lost, a ticket of another
 * registration: no later try changes it).
 */
export interface TournamentRegistrationReply { status: 'booked' | 'already' }

/** Matches per registration: far more than the winner of the largest double-elimination bracket plays. */
export const TOURNAMENT_MATCHES_MAX = 32;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const id: Check<string> = (v): v is string => str(1, 64)(v) && ID.test(v);
const claim: Check<TournamentMatchClaim> = (v): v is TournamentMatchClaim =>
  isObj(v) && Object.keys(v).length === 2 && id(v.ticketId) && int(0, 1)(v.winnerSide);

export const isTournamentRegistration: Check<TournamentRegistration> = (v): v is TournamentRegistration =>
  isObj(v) && Object.keys(v).length === 2 && id(v.profileId) && list(claim, TOURNAMENT_MATCHES_MAX)(v.matches) && v.matches.length >= 1
  && new Set(v.matches.map(m => m.ticketId)).size === v.matches.length;
export const isTournamentRegistrationReply: Check<TournamentRegistrationReply> = (v): v is TournamentRegistrationReply =>
  isObj(v) && lit('booked', 'already')(v.status);
