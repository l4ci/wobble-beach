import { validateCurrentDoc, validateDoc } from './sync-docs';
import type { SyncDoc } from './sync-protocol';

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

/** Reject an invalid/duplicate key rather than silently dropping part of a collection. */
export function normalizeCollection(value: unknown): AccountCollection | null {
  return collectionWith(value, validateDoc);
}

/** Strict boundary for incoming current writes; migration is reserved for persisted sources. */
export function normalizeCurrentCollection(value: unknown): AccountCollection | null {
  return collectionWith(value, validateCurrentDoc);
}

function collectionWith(value: unknown, validate: typeof validateDoc): AccountCollection | null {
  if (!Array.isArray(value)) return null;
  const keys = new Set<string>();
  const out: AccountCollection = [];
  for (const input of value) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const candidate = input as Record<string, unknown>;
    const doc = validate({ key: candidate.key, body: candidate.body, updatedAt: 0 } as SyncDoc);
    if (!doc || keys.has(doc.key)) return null;
    keys.add(doc.key); out.push(doc);
  }
  return out.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}
