/** Server identity; local profiles and saves remain independent. */
export interface AccountSession { readonly accountId: string; readonly isAdmin: boolean; readonly email?: string; readonly csrfToken: string;
  /** ISO time of this account's previous visit (a gap of 30 minutes or more before this one); absent until there was one. */
  readonly previousVisit?: string }
export interface AccountView {
  readonly enabled: boolean;
  readonly session: AccountSession | null;
  readonly pendingConfirmation: boolean;
  /** Masked address a received sign-in link names; absent when the link carries none. */
  readonly pendingAccount?: string;
  readonly busy: boolean;
  readonly status: 'idle' | 'signed-out' | 'sent' | 'error' | 'invalid-link' | 'wrong-browser' | 'wrong-code' | 'code-locked' | 'code-expired' | 'unavailable' | 'rate-limited' | 'cloud-deleted';
  readonly pendingDeletion?: boolean;
  readonly deletionStatus?: 'idle' | 'sent' | 'error' | 'unavailable' | 'rate-limited' | 'deleted';
}
export interface AccountActions {
  requestDeletion?(): Promise<void>;
  confirmDeletion?(): Promise<void>;
  /** Clears a failed deletion request so the box can close; the final stage keeps its status. */
  dismissDeletion?(): void;
  refresh(): Promise<void>;
  requestLink(email: string): Promise<void>;
  confirm(): Promise<void>;
  /** Signs in with the 6-digit code from the mail, in the browser that asked for the link. Spaces and dashes between digits are fine. */
  submitCode(code: string): Promise<void>;
  logout(): Promise<void>;
}
export interface AccountSaveCandidate { readonly source: 'local' | 'device' | 'account'; readonly localId?: string; readonly collection: readonly { key: string; body: unknown; updatedAt: number }[] }
export interface AccountSaveSnapshot extends AccountSaveCandidateSummary { readonly id: string; readonly name: string; readonly revision: number }
export interface AccountSaveCandidateSummary { readonly collection: readonly { key: string; body: unknown; updatedAt: number }[] }
export interface AccountSaveView {
  readonly scope: string | null; readonly epoch: number; readonly busy: boolean;
  /** The original guest save is held back; with a session the player can explicitly play it again. */
  readonly guestHeld: boolean;
  readonly status: 'disabled' | 'signed-out' | 'choose' | 'conflict' | 'ready' | 'pending' | 'paused' | 'device-bound' | 'rate-limited' | 'error' | 'local-error';
  readonly candidates: readonly AccountSaveCandidate[];
  readonly snapshots: readonly AccountSaveSnapshot[];
}
export interface AccountSaveActions {
  reactivate?(): Promise<void>;
  refresh(): Promise<void>;
  select(choice: 'local' | 'device' | 'account', localId?: string): Promise<void>;
  restore(id: string): Promise<void>;
  loadSnapshots(): Promise<void>;
  newDevice(): Promise<void>;
  playAsGuest(): Promise<void>;
}
export interface AccountUi {
  /** App-owned latch: the initial account lookup has settled. A null session before this is not yet a guest. */
  readonly ready: boolean;
  readonly view: AccountView; readonly actions: AccountActions; readonly saves?: { readonly view: AccountSaveView; readonly actions: AccountSaveActions }; open(): void;
}
