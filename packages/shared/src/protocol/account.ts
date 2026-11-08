import type { SyncDoc } from './sync';

/** Atomic, input-free account save. Client timestamps never decide account conflicts. */
export type AccountCollection = SyncDoc[];
export interface AccountSave { collection: AccountCollection; revision: number }
export interface AccountSaveCandidates {
  account: AccountSave | null;
  device: AccountSave & { linked: boolean };
}
export type AccountSaveChoice = 'local' | 'device' | 'account';
export interface AccountSelection { local: AccountCollection; localBackups?: AccountCollection[]; accountRevision: number; deviceRevision: number; choice: AccountSaveChoice }
export interface AccountWrite { collection: AccountCollection; revision: number }
export interface AccountRestore { snapshotId: string; revision: number; local: AccountCollection }
export interface AccountSnapshot extends AccountSave { id: string; name: string }
export interface AccountSnapshotsReply { snapshots: AccountSnapshot[] }
export type AccountSaveErrorCode = 'conflict' | 'account-linked' | 'device-unlinked' | 'unauthorized' | 'not-found' | 'invalid-choice';

const obj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
/** Structure only: the client normalizes the documents themselves (`normalizeCollection`) when it takes them over. */
export const isAccountSave = (v: unknown): v is AccountSave => obj(v) && Array.isArray(v.collection) && Number.isSafeInteger(v.revision) && (v.revision as number) >= 0;
export const isAccountSaveCandidates = (v: unknown): v is AccountSaveCandidates =>
  obj(v) && (v.account === null || isAccountSave(v.account)) && isAccountSave(v.device) && typeof (v.device as { linked?: unknown }).linked === 'boolean';
export const isAccountSnapshotsReply = (v: unknown): v is AccountSnapshotsReply =>
  obj(v) && Array.isArray(v.snapshots) && v.snapshots.every(s => isAccountSave(s) && typeof (s as { id?: unknown }).id === 'string' && typeof (s as { name?: unknown }).name === 'string');

/** The signed-in session: `GET /account` and `POST /account/confirm`. `email` is absent for accounts without one. */
export interface SessionReply { accountId: string; isAdmin: boolean; email?: unknown; csrfToken: string }
export const isSessionReply = (v: unknown): v is SessionReply =>
  obj(v) && typeof v.accountId === 'string' && v.accountId !== '' && typeof v.isAdmin === 'boolean' && typeof v.csrfToken === 'string' && v.csrfToken !== '';
/** `POST /account/login` and `/account/delete-link` (202). */
export const isSentReply = (v: unknown): v is { status: 'sent' } => obj(v) && v.status === 'sent';
