import { validateDoc, type SyncDoc, normalizeCollection, type AccountCollection } from '@wobble/shared';

/** Trusted persisted sources may contain legacy equipment. Never use this for incoming mutations. */
export function storedDoc(doc: SyncDoc): SyncDoc {
 if(!doc.key.startsWith('profile:')||doc.body===null)return doc;
 const normalized=validateDoc(doc);
 if(!normalized)throw new Error('invalid stored document');
 return normalized;
}
export function storedCollection(collection: AccountCollection): AccountCollection {
 const normalized=normalizeCollection(collection);
 if(!normalized)throw new Error('invalid stored account collection');
 return normalized;
}
