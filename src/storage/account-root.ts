import type { AccountCollection } from '@wobble/shared/protocol';
import type { InputPreferences } from '../profile/input-selection';

/** Persisted account format. AccountRepository owns its reads and transitions. */
export const ACCOUNT_STORE_KEY = 'bv.accounts.v1';
export interface AccountEnvelope {
  collection: AccountCollection; base: AccountCollection; revision: number; dirty: boolean; generation: number;
  preferences: InputPreferences; activeId: string | null; deviceToken: string;
  conflicts: { id: string; collection: AccountCollection }[];
}
/**
 * Temporary device-only recovery state, removed by the successful activation commit.
 * Additive optional v1 field: older roots need no migration or version bump. Older builds ignore it;
 * downgrading while a selection is pending cannot provide these recovery guarantees.
 */
export interface PendingSelection {
  accountId: string; local: LocalCapture; other: AccountCollection | null; guest: Record<string, string> | null; dropGuest?: boolean;
  /** Once another request joined, a 409 cannot prove that no request committed. */
  shared?: boolean;
}
export interface AccountRoot { version: 1; scope: string | null; epoch: number; holdGuest: boolean; guestLinked: boolean; disabled: boolean; accounts: Record<string, AccountEnvelope>; signedOut?: boolean; accountDevices?: Record<string, string>; guestBaselines?: Record<string, string>; guestGeneration?: number; selection?: PendingSelection }
export interface LocalCapture { collection: AccountCollection; preferences: InputPreferences; activeId: string | null; scope: string | null; epoch: number; generation: number }

export interface AccountPosition { scope: string | null; epoch: number }
export type AccountActivation = { accountId: string; collection: AccountCollection; revision: number; deviceToken: string; capture: LocalCapture; transferPreferences: boolean; reactivate?: boolean; dropGuest?: boolean };
export type AccountWriteCommit = { conflict: true; id: string; attempted: AccountCollection } | { conflict: false; before: AccountCollection; collection: AccountCollection; generation: number };
