import type { VerifiedResult } from '@wobble/shared';
import { runBackTo, runPlace, type RunPlaceTicket } from '@wobble/shared/match';
import type { CommitInput, CommitStep, NewTicket, StoredTicket } from './match-store';

/**
 * The order of the matches in a Bonus Run on the server (#3118). It is checked when a ticket is issued, and again when its log comes: the
 * match before may still be under way at issue. Both stores hold the account's lock then, so two results of one run never pass together.
 */
export type RunRow = Pick<StoredTicket, 'id' | 'rules' | 'status' | 'startedAt' | 'expiresAt' | 'closedAt'> & { /** Of a settled ticket. */ result: Pick<VerifiedResult, 'winner' | 'ending'> | null };

/** What the order reads of another run ticket of the profile. */
function runTicketOf({ rules, status, startedAt, expiresAt, result }: RunRow, now: number): RunPlaceTicket {
  const { step, picks, seed, card } = rules.run!;
  const state = status === 'settled' && result ? result.ending === 'giveup' ? 'gaveUp' : result.winner === 0 ? 'won' : 'lost'
    : status === 'open' && startedAt !== null && expiresAt > now ? 'playing' : 'none';
  return { step, picks, state, ...(seed === undefined ? {} : { seed }), ...(card && { card }) };
}

/** The run tickets of a profile as the order reads them: by settlement, then by number, so that a win stands before its next match. */
export const runTicketsOf = (rows: readonly RunRow[], now: number): RunPlaceTicket[] =>
  [...rows].sort((a, b) => (a.closedAt ?? 0) - (b.closedAt ?? 0) || a.rules.run!.step - b.rules.run!.step || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(r => runTicketOf(r, now));

/** Whether a run ticket may be issued; else the match its run goes on from, null when it is over. */
export function runAdmission(t: Pick<NewTicket, 'rules'>, others: readonly RunPlaceTicket[]): { kind: 'ok' } | { kind: 'run-order'; from: number | null } {
  const { run } = t.rules;
  return !run || runPlace(run, others) !== 'refused' ? { kind: 'ok' } : { kind: 'run-order', from: runBackTo(run, others) };
}

/** Whether `step` would verify or book the log of a run match, so its place decides first. */
export const needsRunPlace = (t: StoredTicket, step: CommitStep): boolean => t.rules.run !== undefined && t.status === 'open'
  && (step.result.kind === 'digest' || step.result.kind === 'verify' || (step.result.kind === 'verdict' && step.result.verdict.status === 'accepted'));

/**
 * `step` when the match follows in its run among the other run tickets `rows`. A match whose match before is undecided waits: the answer
 * goes out at once and the client sends the log again, at most until the ticket before expires. Any other one is closed and books nothing.
 */
export function inRunOrder(step: CommitStep, t: StoredTicket, rows: readonly RunRow[], seat: 0 | 1, { digest, now }: Pick<CommitInput, 'digest' | 'now'>): CommitStep {
  const place = runPlace(t.rules.run!, runTicketsOf(rows, now));
  if (place === 'waits') return { act: 'reply', result: { kind: 'waits' } };
  if (place === 'follows') {
    if (step.act !== 'write' || step.patch.status !== 'settled') return step;
    // Two results can come in the same millisecond, and the clock can step back: a result still stands after every earlier one.
    return { ...step, patch: { ...step.patch, closedAt: rows.reduce((at, r) => r.status === 'settled' ? Math.max(at, (r.closedAt ?? 0) + 1) : at, now) } };
  }
  // `disagree` is a reason that clients before #3118 can read.
  return { act: 'write', patch: { seat, ...(digest ? { digest } : {}), status: 'rejected', reason: 'disagree', closedAt: now, dueAt: null }, result: { kind: 'verdict', verdict: { status: 'rejected', reason: 'disagree' } } };
}
