import { inputFrames, startResimulation, type CanonicalOutcome, type ReplayHead } from '@wobble/shared/match';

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
  /** Re-simulations running at once, process wide. */
  maxVerifying: number;
  /** Re-simulations waiting for a slot. */
  maxQueued: number;
  /** Wall-clock budget of one re-simulation, from the moment it starts running. */
  deadlineMs: number;
  /** Frames stepped per slice before the event loop gets a turn. */
  chunkTicks: number;
}
export const DEFAULT_MATCH_LIMITS: MatchLimits = {
  maxOpenTickets: 20, issueJoinPerMinute: 10, issueJoinPerHour: 120, submitPerMinute: 6, submitPerHour: 60,
  maxVerifying: 1, maxQueued: 8, deadlineMs: 2000, chunkTicks: 4096,
};

export class VerifierBusyError extends Error { constructor() { super('verifier-busy'); } }
export class VerifierTimeoutError extends Error { constructor() { super('verifier-timeout'); } }

export type StartResimulation = typeof startResimulation;
export interface Verifier { verify(head: ReplayHead, body: string, length: number): Promise<CanonicalOutcome> }

const tick = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });

/**
 * Re-simulates a log in slices of `chunkTicks`, yielding to the event loop in between, under a wall-clock deadline. At most
 * `maxVerifying` run and `maxQueued` wait; one more is refused (`VerifierBusyError`) before it costs anything.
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
    async verify(head, body, length) {
      await acquire();
      try {
        const began = now();
        const sim = start(head, inputFrames(body, length));
        for (;;) {
          const outcome = sim.advance(limits.chunkTicks);
          if (outcome) return outcome;
          if (now() - began > limits.deadlineMs) throw new VerifierTimeoutError();
          await tick();
        }
      } finally { release(); }
    },
  };
}
