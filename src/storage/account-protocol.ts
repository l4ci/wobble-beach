import type { AccountCollection, SyncDoc } from '@wobble/shared/protocol';
import { gateLevelItems, validateCurrentDoc, validateDoc } from './sync-docs';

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
  return gateLevelItems(out).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
}
