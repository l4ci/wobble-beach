import { describeError } from './error-log';

/** Pauses before each cleanup attempt after an interrupted deletion. */
export const DELETION_RETRY_DELAYS_MS: readonly number[] = [1_000, 5_000, 15_000, 60_000, 300_000];

export interface DeletionRecovery {
  /** True from an interrupted deletion until a cleanup succeeded. */
  locked(): boolean;
  /** An interrupted deletion: lock at once, then run the cleanup until it succeeds or the attempts are used up. */
  interrupted(cause: unknown): void;
  /** No further attempt starts (shutdown). */
  stop(): void;
}

/**
 * The runtime lock after an interrupted deletion. Only a complete `reconcile` opens it again; when every attempt failed it stays
 * until a restart (docs/account-operations.md). The log names error class, code and message, never ids, mail addresses or hashes.
 */
export function deletionRecovery(reconcile: () => Promise<void>, delaysMs: readonly number[] = DELETION_RETRY_DELAYS_MS): DeletionRecovery {
  let locked = false, running = false, stopped = false, faults = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = (attempt: number): void => {
    running = !stopped && attempt < delaysMs.length;
    if (running) timer = setTimeout(() => { void run(attempt); }, delaysMs[attempt]);
  };
  const run = async (attempt: number): Promise<void> => {
    const seen = faults;
    try { await reconcile(); }
    catch (error) {
      const last = attempt + 1 === delaysMs.length;
      console.error(`account deletion cleanup failed ${attempt + 1} of ${delaysMs.length} times; cloud and accounts stay locked${last ? ' until restart' : ''}: ${describeError(error)}`);
      schedule(attempt + 1);
      return;
    }
    // Another deletion was interrupted meanwhile: this cleanup may have read the journal before it.
    if (seen !== faults) { schedule(0); return; }
    running = false; locked = false;
    console.log('account deletion cleanup finished; cloud and accounts are open again');
  };
  return {
    locked: () => locked,
    interrupted(cause) {
      locked = true; faults++;
      console.error(`account deletion failed after its fence commit; cloud and accounts are locked: ${describeError(cause)}`);
      if (!running) schedule(0);
    },
    stop() { stopped = true; clearTimeout(timer); },
  };
}
