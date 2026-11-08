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
