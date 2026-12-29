import type { VerifiedResult } from '@wobble/shared';
import { runBackTo, runPlace, type RunPlace, type RunPlaceTicket } from '@wobble/shared/match';
import type { CommitInput, CommitStep, NewTicket, StoredTicket } from './match-store';

/**
 * The order of the matches in a Bonus Run on the server (#3118). It is checked when a ticket is issued, and again when its log comes: the
 * match before may still be under way at issue. Both stores hold the account's lock then, so two results of one run never pass together.
 */
export type RunRow = Pick<StoredTicket, 'rules' | 'status' | 'startedAt' | 'expiresAt'> & { /** Of a settled ticket. */ result: Pick<VerifiedResult, 'winner' | 'ending'> | null };

/** What the order reads of another run ticket of the profile. */
export function runTicketOf({ rules, status, startedAt, expiresAt, result }: RunRow, now: number): RunPlaceTicket {
  const { step, picks, seed } = rules.run!;
  const state = status === 'settled' && result ? result.ending === 'giveup' ? 'gaveUp' : result.winner === 0 ? 'won' : 'lost'
    : status === 'open' && startedAt !== null && expiresAt > now ? 'playing' : 'none';
  return { step, picks, state, ...(seed === undefined ? {} : { seed }) };
}

/** Whether a run ticket may be issued; else the match its run goes on from, null when it is over. */
export function runAdmission(t: Pick<NewTicket, 'rules'>, others: readonly RunPlaceTicket[]): { kind: 'ok' } | { kind: 'run-order'; from: number | null } {
  const { run } = t.rules;
  return !run || runPlace(run, others) !== 'refused' ? { kind: 'ok' } : { kind: 'run-order', from: runBackTo(run, others) };
}

/** Whether `step` would verify or book the log of a run match, so its place decides first. */
export const needsRunPlace = (t: StoredTicket, step: CommitStep): boolean => t.rules.run !== undefined && t.status === 'open'
  && (step.result.kind === 'digest' || step.result.kind === 'verify' || (step.result.kind === 'verdict' && step.result.verdict.status === 'accepted'));

/** `step` when the match follows in its run. A match whose match before is undecided waits; any other one is closed and books nothing. */
export function inRunOrder(step: CommitStep, place: RunPlace, seat: 0 | 1, { digest, now }: Pick<CommitInput, 'digest' | 'now'>): CommitStep {
  if (place === 'follows') return step;
  if (place === 'waits') return { act: 'reply', result: { kind: 'waits' } };
  // `disagree` is a reason that clients before #3118 can read.
  return { act: 'write', patch: { seat, ...(digest ? { digest } : {}), status: 'rejected', reason: 'disagree', closedAt: now, dueAt: null }, result: { kind: 'verdict', verdict: { status: 'rejected', reason: 'disagree' } } };
}
export const runPlaceOf = (t: StoredTicket, others: readonly RunPlaceTicket[]): RunPlace => runPlace(t.rules.run!, others);
