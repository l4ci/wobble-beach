import type { MatchGiveUp, MatchSubmission, MatchVerdict, TournamentRegistrationReply, VerifiedResult } from '@wobble/shared/protocol';
import type { PlaceFrames } from '../sim/replay';
import { encodeInputBody } from '../storage/input-body';
import type { Reply } from './online/match-ticket';

/**
 * The one reading of a match-log upload reply (#1601), for the online seat (`online/match-ticket.ts`), the local tickets
 * (`local-tickets.ts`) and the result queue (`result-queue.ts`). Each caller keeps its own policy per outcome:
 * - `booked`: the server accepted the log (200 accepted).
 * - `stored`: the server holds a log of this ticket and the verdict is still to come: 202 pending, or 409 `ticket-used`
 *   (an earlier send was stored). The seat and the queue read the ticket's status for the verdict; the local tickets read
 *   nothing more except for career tickets, whose queued status confirms progress.
 * - `transient`: the server never took the log: no reply (status 0, signed out included), busy (429) or failing (5xx). A
 *   later send may land: the seat and the local tickets hand it to the result queue, the queue keeps it.
 * - `unknown`: a success status whose body cannot be read (cut off, not a verdict). The server may have booked the log, so this is
 *   no refusal (#2788); a second send of the same log repeats the stored verdict.
 * - `final`: no later send can change it: a rejected verdict, void, expired, unjoined, not found or any other refusal.
 */
export type UploadOutcome = 'booked' | 'stored' | 'transient' | 'unknown' | 'final';

/** No reply (status 0), busy (429) or failing (5xx): the server did not take the request, a later one may succeed. */
/** A reply status a later try can change: no answer, a busy or a failing server. */
export const transientStatus = (status: number): boolean => status === 0 || status === 429 || status >= 500;

export function uploadOutcome(r: Reply<MatchVerdict>): UploadOutcome {
  if (r.ok) return r.body.status === 'accepted' ? 'booked' : r.body.status === 'pending' ? 'stored' : 'final';
  if (r.error === 'ticket-used') return 'stored';
  if (r.status >= 200 && r.status < 300) return 'unknown';
  return transientStatus(r.status) ? 'transient' : 'final';
}

/**
 * A tournament podium registration reply (#1346 AC-7). Unlike an upload, a 409 is `transient`: the server answers 409
 * `unsettled` while a ticket of the bracket still waits for its verdict, so a later try can book it (f49ca69b7; the client
 * contract in `TicketClient.register`). `booked` covers 200 booked and 200 already.
 */
export type RegistrationOutcome = 'booked' | 'transient' | 'final';

export function registrationOutcome(r: Reply<TournamentRegistrationReply>): RegistrationOutcome {
  if (r.ok) return 'booked';
  return r.status === 409 || transientStatus(r.status) ? 'transient' : 'final';
}

/** The upload body of a match log: the frame count, the encoded frames and the checksum as an unsigned 32-bit number, plus the give-up flag of a match that ended on one (#2410). */
export function matchSubmission(end: { frames: readonly PlaceFrames[]; checksum: number; giveUp?: MatchGiveUp }): MatchSubmission {
  return { length: end.frames.length, body: encodeInputBody(end.frames), checksum: end.checksum >>> 0, ...(end.giveUp ? { giveUp: { seat: end.giveUp.seat } } : {}) };
}

/** Career tickets count only a completed win by the human seat, matching the server's career rule. */
export const verifiedCareerWin = (result: VerifiedResult): boolean => result.winner === 0 && result.ending === undefined;
