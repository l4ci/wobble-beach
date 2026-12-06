import type { AccountProof } from './account-save-store';

/** Waits for deletion work, checks the live session, fence and device, then starts the operation without yielding.
 * Account-bound memory calls share this guard; internal settlement and purge helpers retain their own entry points. */
export type MemoryAccountGuard = <T>(proof: AccountProof, device: string, run: () => T | Promise<T>, linked?: boolean) => Promise<T>;
