import { MOVES, TEAM, inputFrames, installMoves, installTeam, startResimulation, type CanonicalOutcome, type ReplayHead } from '@wobble/shared/match';

installMoves(MOVES); installTeam(TEAM);   // a playtest ticket (#2982) and one for two against two (#3327) play with them

/** Every bound of the match routes in one place; tests override single values through `AppDeps.matches.limits`. */
export interface MatchLimits {
  /** Open unexpired tickets one account may hold as issuer. */
  maxOpenTickets: number;
  /** Per account: issue and join together. */
  issueJoinPerMinute: number;
  issueJoinPerHour: number;
  /** Per account: result submits. */
  submitPerMinute: number;
  submitPerHour: number;
  /**
   * Per account: online checkpoints (a client checkpoints every 2 s of play: 30 a minute; two matches at once leave half of the limit free) and, apart from them, ticket status
   * reads (one every 15 s while the link is down or the ticket is open: 4 a minute), so a checkpoint burst cannot starve
   * presence. Each hourly limit is 60 times its minute limit, so it never binds before the minute limit (design 9.9, rule 24).
   */
  checkpointPerMinute: number;
  checkpointPerHour: number;
  statusPerMinute: number;
  statusPerHour: number;
  /** Verification jobs (log digest plus re-simulation) running at once, process wide. */
  maxVerifying: number;
  /** Jobs waiting for a slot. */
  maxQueued: number;
  /** Total time holding a slot per submission: digest walk and re-simulation together, excluding queue and database waits. */
  deadlineMs: number;
  /** Frames stepped per slice before the event loop gets a turn. */
  chunkTicks: number;
}
/**
 * Buckets of the matches' budget table. One active account holds up to eight keys (minute and hour for issue and join,
 * submit, checkpoint and status), and an hourly key lives for an hour: 100 000 buckets serve 12 500 accounts that use every
 * route within one hour, 25 000 that only play (checkpoint and status), about 15 MB at most. A full table refuses a new
 * key, and an honest seat would be refused (design 9.9, rule 24).
 */
export const MATCH_BUDGET_BUCKETS = 100_000;
/**
 * Worst case these bounds allow. One job costs at most `deadlineMs` plus one slice past it: 2 s plus 4096 ticks, about
 * 4–19 ms on the measuring machine (`test/match-verify.measure.ts`). A job reaches a slot only for a ticket of the
 * submitting account that the row cannot answer alone: an open, unexpired one, or one where this seat already stored a
 * digest (a repeat needs the digest to tell its own log from another). Every other submit answers from the ticket row
 * with no expansion. One account can start at
 * most `submitPerMinute` jobs a minute (6 × 2 s = 12 s of CPU a minute, 120 s an hour at the hourly cap), all on the one
 * slot, so the verifier never takes more than one core. Five accounts at their cap fill that slot: the others then get
 * `503 verifier-busy` (or wait behind at most 8 jobs, 16 s) and retry, their tickets stay open. What bounds that is the
 * per-account budget, the login needed for an account and the queue cap; the rest of the server keeps running because a
 * job yields to the event loop after every slice.
 */
export const DEFAULT_MATCH_LIMITS: MatchLimits = {
  maxOpenTickets: 20, issueJoinPerMinute: 10, issueJoinPerHour: 120, submitPerMinute: 6, submitPerHour: 60, checkpointPerMinute: 120, checkpointPerHour: 7200, statusPerMinute: 20, statusPerHour: 1200,
  maxVerifying: 1, maxQueued: 8, deadlineMs: 2000, chunkTicks: 4096,
};

export class VerifierBusyError extends Error { constructor() { super('verifier-busy'); } }
export class VerifierTimeoutError extends Error { constructor() { super('verifier-timeout'); } }

export type StartResimulation = typeof startResimulation;

/** What a job may do while it holds a slot. Both throw `VerifierTimeoutError` once the job's budget is spent. */
export interface VerifySlot {
  /** Call between pieces of work (the digest walk calls it when it yields). */
  check(): void;
  /** Re-simulates a scanned log in slices of `chunkTicks`, yielding to the event loop in between; `every` > 0 keeps its checksum trail and score events. */
  resimulate(head: ReplayHead, body: string, length: number, every?: number): Promise<CanonicalOutcome>;
}
/** Compute time shared by the digest and re-simulation runs of one request; database and queue waits do not hold a slot. */
export interface VerifyBudget { spentMs: number }
export interface Verifier { run<T>(job: (slot: VerifySlot) => Promise<T>, budget?: VerifyBudget): Promise<T> }

const tick = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });

/**
 * Runs verification jobs under a process-wide bound: at most `maxVerifying` run and `maxQueued` wait; one more is
 * refused (`VerifierBusyError`) before it costs anything. A shared budget bounds expansion across separate runs.
 */
export function createVerifier(limits: MatchLimits, now: () => number, start: StartResimulation = startResimulation): Verifier {
  let running = 0;
  const waiting: (() => void)[] = [];
  const acquire = async (): Promise<void> => {
    if (running < limits.maxVerifying) { running++; return; }
    if (waiting.length >= limits.maxQueued) throw new VerifierBusyError();
    await new Promise<void>(resolve => { waiting.push(resolve); }); // the releasing run hands its slot over
  };
  const release = (): void => { const next = waiting.shift(); if (next) next(); else running--; };
  return {
    async run(job, budget = { spentMs: 0 }) {
      await acquire();
      const began = now();
      try {
        const check = (): void => { if (budget.spentMs + now() - began > limits.deadlineMs) throw new VerifierTimeoutError(); };
        if (budget.spentMs > limits.deadlineMs) throw new VerifierTimeoutError();
        const result = await job({
          check,
          async resimulate(head, body, length, every = 0) {
            const sim = start(head, inputFrames(body, length, head.rules.team ? 4 : 2), [], every);
            for (;;) {
              const outcome = sim.advance(limits.chunkTicks);
              check(); // before the outcome counts: a final slice that ends past the budget still times out
              if (outcome) return outcome;
              await tick();
            }
          },
        });
        check();
        return result;
      } finally { budget.spentMs += Math.max(0, now() - began); release(); }
    },
  };
}
