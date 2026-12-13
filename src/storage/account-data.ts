import type { AccountCollection } from '@wobble/shared/protocol';
import { KEYS } from './keys';
import { parseLocalKey } from './doc-keys';
import { cyrb53 } from './sync-core';

export const collectionsEqual = (a: AccountCollection, b: AccountCollection): boolean => JSON.stringify(a) === JSON.stringify(b);
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const isGuestKey = (key: string): boolean => key === KEYS.identities || key === KEYS.activeProfile || parseLocalKey(key) !== null;
/** Identifies the guest collection a device last linked or signed out with; persisted in `guestBaselines`, so the format stays fixed. */
export function guestHash(c: AccountCollection): string {
  const text = JSON.stringify(c);
  return `${text.length}:${cyrb53(text).toString(36)}`;
}
