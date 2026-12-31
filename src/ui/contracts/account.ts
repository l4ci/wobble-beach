/** Server identity; local profiles and saves remain independent. */
export interface AccountSession { readonly accountId: string; readonly isAdmin: boolean; readonly email?: string; readonly csrfToken: string;
  /** ISO time of this account's previous visit (a gap of 30 minutes or more before this one); absent until there was one. */
  readonly previousVisit?: string;
  /** Fixed random player number of this account; absent with an older server. */
  readonly tag?: number }
/**
 * "Sign out other devices" (#2649). `idle`: nothing asked for, or the code is void; `code`: a code is on its way and can be confirmed; `done`.
 * `problem`: why the last step did not go through. All but `unknown` mean that this step ended no session; with `unknown` no answer
 * came back, and confirming the same code again is safe. In `idle` a problem asks for a new code.
 * `unsettled`: a confirmation of this session got no answer and none has gone through since, so the other sessions may have ended.
 */
export interface SignOutOthersView {
  readonly stage: 'idle' | 'code' | 'done';
  readonly problem: null | 'failed' | 'rate-limited' | 'wrong-code' | 'code-locked' | 'code-expired' | 'unknown';
  readonly unsettled?: true;
}
export interface AccountView {
  readonly enabled: boolean;
  readonly session: AccountSession | null;
  readonly pendingConfirmation: boolean;
  /** Masked address a received sign-in link names; absent when the link carries none. */
  readonly pendingAccount?: string;
  readonly busy: boolean;
  /** Address of the open sign-in mail, whose code can still be typed; absent when none is open. */
  readonly mailTo?: string;
  readonly status: 'idle' | 'signed-out' | 'sent' | 'email' | 'error' | 'invalid-link' | 'wrong-browser' | 'wrong-code' | 'code-locked' | 'code-expired' | 'unavailable' | 'rate-limited' | 'cloud-deleted' | 'save-choice-pending' | 'unsent-changes';
  /** The wait a refused (429) sign-in request named in its Retry-After, in ms; absent when it named none or the last request was not refused. */
  readonly retryAfterMs?: number;
  readonly pendingDeletion?: boolean;
  readonly deletionStatus?: 'idle' | 'sent' | 'error' | 'unavailable' | 'rate-limited' | 'deleted';
  readonly signOutOthers?: SignOutOthersView;
}
export interface AccountActions {
  requestDeletion?(): Promise<void>;
  confirmDeletion?(): Promise<void>;
  /** Clears a failed deletion request so the box can close; the final stage keeps its status. */
  dismissDeletion?(): void;
  /** Mails the code that `confirmSignOutOthers` needs; ends no session. */
  requestSignOutOthers?(): Promise<void>;
  /** Ends every other session of the account with the code from the mail. Never repeated on its own. */
  confirmSignOutOthers?(code: string): Promise<void>;
  /** Drops the open attempt; sends nothing. No effect while a request runs. */
  dismissSignOutOthers?(): void;
  /** Reads the session. Without one, an open mail (`sent`, `wrong-code`) and a link or sign-out message stay; other states reset. */
  refresh(): Promise<void>;
  /** Sends nothing while another request runs (`AccountView.busy`) and then resolves to `false`: the status is not this mail's. */
  requestLink(email: string): Promise<boolean | void>;
  confirm(): Promise<void>;
  /** Signs in with the 6-digit code from the mail, in the browser that asked for the link. Spaces and dashes between digits are fine. */
  submitCode(code: string): Promise<void>;
  logout(): Promise<void>;
}
export interface AccountSaveCandidateSummary { readonly collection: readonly { key: string; body: unknown; updatedAt: number }[] }
/** One save of a conflict. `local`: on this device. `account`: in the account. `tab`: a finished result of another tab of this browser. */
export interface AccountSaveCandidate extends AccountSaveCandidateSummary { readonly source: 'local' | 'account' | 'tab' }
/** Exactly two saves; the player keeps one and the other one is deleted for good. Nothing is merged. */
export interface AccountSaveConflict { readonly local: AccountSaveCandidate; readonly other: AccountSaveCandidate }
/**
 * What a save reply of the account API says about the economy (#1347): `live` once the server owns gold, XP and items, so
 * guest gold and items are not imported; `shadow` before. Optional until the server sends it (plan T2 of #1347).
 */
export interface AccountSaveReply { readonly economy?: 'live' | 'shadow' }
export interface AccountSaveView {
  readonly scope: string | null; readonly epoch: number; readonly busy: boolean;
  readonly status: 'disabled' | 'signed-out' | 'conflict' | 'ready' | 'pending' | 'paused' | 'device-bound' | 'rate-limited' | 'error' | 'local-error';
  /** The open conflict while `status` is `conflict`; the object stays the same while its two saves do not change. */
  readonly conflict: AccountSaveConflict | null;
}
export interface AccountSaveActions {
  reactivate?(): Promise<void>;
  refresh(): Promise<void>;
  /** Keeps one save of the open conflict (`local` or `other`) and deletes the other one. A failure keeps both and the conflict. */
  resolve(keep: 'local' | 'other'): Promise<void>;
  newDevice(): Promise<void>;
}
export interface AccountUi {
  /** App-owned latch: the initial account lookup has settled. A null session before this is not yet a guest. */
  readonly ready: boolean;
  /** Opens the popup for the pending save conflict. */
  openConflict?(): void;
  readonly view: AccountView; readonly actions: AccountActions; readonly saves?: { readonly view: AccountSaveView; readonly actions: AccountSaveActions };
  /** Opens the Account window (#2888); `visibility` brings the choice who sees the profile into view. */
  open(section?: 'visibility'): void;
}
