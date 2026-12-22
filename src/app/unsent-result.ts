import type { MatchSubmission } from '@wobble/shared/protocol';
import type { CareerConfirmation, QueuedResult, ResultParticipant } from '../storage/account-economy';

/**
 * What the result queue takes in: a `QueuedResult` that may name its state (`pending`: the upload may have reached the server).
 * `lateGiveUp`: a bot give-up, which the server books after the ticket's expiry too (#2683).
 */
export type UnsentResult = Omit<QueuedResult, 'state' | 'keepUntil'> & { state?: QueuedResult['state']; lateGiveUp?: true };

/** The parts of a result the server did not take; each caller of the queue fills the same fields. */
export interface UnsentResultParts {
  accountId: string; ticketId: string; expiresAt: number; submission: MatchSubmission; participants: ResultParticipant[];
  career?: CareerConfirmation; state?: QueuedResult['state']; lateGiveUp?: true; unread?: true;
}

/** The one place a result for the queue is built: `career` and `state` appear only when given. */
export function unsentResult(p: UnsentResultParts): UnsentResult {
  return {
    accountId: p.accountId, ticketId: p.ticketId, submission: p.submission, expiresAt: p.expiresAt, participants: p.participants,
    ...(p.career ? { career: p.career } : {}), ...(p.state ? { state: p.state } : {}), ...(p.lateGiveUp ? { lateGiveUp: true } : {}), ...(p.unread ? { unread: true } : {}),
  };
}
