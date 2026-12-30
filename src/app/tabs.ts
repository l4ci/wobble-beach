import { ACCOUNT_STORE_KEY } from '../storage/account-root';
import { parseLocalKey } from '../storage/doc-keys';
import { KEYS } from '../storage/keys';
import type { TabCoordinator } from './cloud';

const LOCK = 'wobble-beach-cloud-sync-v2';
const STORE_LOCK = 'wobble-beach-storage';

/** Web Locks decide the one syncing tab; `null` where they do not exist (the game then stays local-only). */
export function browserTabs(): TabCoordinator | null {
  const locks = (navigator as Navigator & { locks?: LockManager }).locks;
  if (!locks) return null;
  return {
    // The lock callback never settles: the right lasts until the tab goes away, then the next queued request is granted.
    whenOwner: run => { void locks.request(LOCK, () => { run(); return new Promise<never>(() => {}); }); },
    exclusive: <T>(fn: () => Promise<T>) => locks.request(STORE_LOCK, fn) as Promise<T>,
    onForeignWrite: fn => window.addEventListener('storage', e => { if (e.key === KEYS.sync || e.key === null) fn(); }),
  };
}

/** Calls `fn` when another page wrote the account store (sign-in, activation, sign-out): this page's pinned scope may be stale. */
export function onAccountStoreWrite(fn: () => void): void {
  window.addEventListener('storage', e => { if (e.key === ACCOUNT_STORE_KEY || e.key === null) fn(); });
}

/** Calls `fn` when another page wrote the guest save, and when this page comes back: a sleeping page may have missed the write. */
export function onGuestSaveWrite(fn: () => void): void {
  window.addEventListener('storage', e => { if (e.key === null || e.key === KEYS.identities || parseLocalKey(e.key) !== null) fn(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fn(); });
}
