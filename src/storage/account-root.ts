import { normalizeCollection } from './account-protocol';
import type { AccountCollection } from '@wobble/shared/protocol';
import { decodeInputPreferences, type InputPreferences } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';

/**
 * The stored account and cloud state of this device (`bv.accounts.v1`), its validation, and the transitions other layers
 * trigger without owning an `AccountRepository`: whether the guest save may sync, holding it, and disabling the cloud
 * after a deletion. `AccountRepository` keeps the transitions bound to its pinned scope (activate, sign out, adopt).
 * Everything goes through the injected key-value store; callers that race other tabs hold the shared storage lock.
 */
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
const emptyRoot = (): AccountRoot => ({ version: 1, scope: null, epoch: 0, holdGuest: false, guestLinked: false, disabled: false, accounts: {} });
export const collectionsEqual = (a: AccountCollection, b: AccountCollection): boolean => JSON.stringify(a) === JSON.stringify(b);
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
export const isGuestKey = (key: string): boolean => key === KEYS.identities || key === KEYS.activeProfile || /^bv\.(stats|streak)\./.test(key);

/** Invalid persisted ownership never becomes a fresh guest namespace. */
export function readAccountRoot(kv: KeyValueStore): AccountRoot {
  const raw = kv.get(ACCOUNT_STORE_KEY); if (raw === null) return emptyRoot();
  const r = JSON.parse(raw) as AccountRoot;
  if (!r || typeof r.holdGuest !== 'boolean' || typeof r.guestLinked !== 'boolean' || Array.isArray(r.accounts) || r.version !== 1 || (r.scope !== null && typeof r.scope !== 'string') || !Number.isSafeInteger(r.epoch) || r.epoch < 0 || !r.accounts || typeof r.accounts !== 'object') throw new Error('account state invalid');
  if (r.disabled === undefined) r.disabled = false;
  if (typeof r.disabled !== 'boolean') throw new Error('cloud disable state invalid');
  if (r.signedOut !== undefined && typeof r.signedOut !== 'boolean') throw new Error('account sign-out state invalid');
  if (r.guestGeneration !== undefined && (!Number.isSafeInteger(r.guestGeneration) || r.guestGeneration < 0)) throw new Error('guest generation invalid');
  if (r.accountDevices !== undefined && (!r.accountDevices || Array.isArray(r.accountDevices) || typeof r.accountDevices !== 'object' || Object.values(r.accountDevices).some(token => typeof token !== 'string' || !token))) throw new Error('account device state invalid');
  if (r.guestBaselines !== undefined && (!r.guestBaselines || Array.isArray(r.guestBaselines) || typeof r.guestBaselines !== 'object' || Object.values(r.guestBaselines).some(hash => typeof hash !== 'string' || !hash))) throw new Error('account guest baseline invalid');
  if (r.selection !== undefined) {
    const selection = r.selection, local = selection?.local;
    const collection = normalizeCollection(local?.collection), other = selection?.other === null ? null : normalizeCollection(selection?.other);
    if (!selection || (selection.shared !== undefined && typeof selection.shared !== 'boolean') || (selection.dropGuest !== undefined && typeof selection.dropGuest !== 'boolean') || typeof selection.accountId !== 'string' || !selection.accountId || !local || !collection || (selection.other !== null && !other)
      || (local.scope !== null && typeof local.scope !== 'string') || !Number.isSafeInteger(local.epoch) || local.epoch < 0 || !Number.isSafeInteger(local.generation) || local.generation < 0
      || (local.activeId !== null && typeof local.activeId !== 'string') || (selection.guest !== null && (!selection.guest || Array.isArray(selection.guest) || typeof selection.guest !== 'object'
        || Object.entries(selection.guest).some(([key, value]) => !isGuestKey(key) || typeof value !== 'string')))) throw new Error('account selection invalid');
    local.collection = collection; local.preferences = decodeInputPreferences(local.preferences); selection.other = other;
  }
  for (const env of Object.values(r.accounts)) {
    const collection = normalizeCollection(env.collection), base = normalizeCollection(env.base);
    if (!env || typeof env.dirty !== 'boolean' || (env.activeId !== null && typeof env.activeId !== 'string') || !collection || !base || !Number.isSafeInteger(env.revision) || env.revision < 1 || !Number.isSafeInteger(env.generation) || env.generation < 0 || typeof env.deviceToken !== 'string' || !env.deviceToken) throw new Error('account state invalid');
    env.collection = collection; env.base = base; env.preferences = decodeInputPreferences(env.preferences);
    env.conflicts ??= [];
    if (!Array.isArray(env.conflicts) || new Set(env.conflicts.map(c => c?.id)).size !== env.conflicts.length) throw new Error('account conflicts invalid');
    for (const candidate of env.conflicts) {
      const docs = normalizeCollection(candidate?.collection);
      if (!candidate || typeof candidate.id !== 'string' || !candidate.id || !docs) throw new Error('account conflicts invalid');
      candidate.collection = docs;
    }
    if (env.dirty !== !collectionsEqual(collection, base)) throw new Error('account outbox invalid');
    // Dormant accounts may still hold version 0/1 preferences; activation reduces them with the device's capabilities.
  }
  if (r.scope !== null && !Object.prototype.hasOwnProperty.call(r.accounts, r.scope)) throw new Error('account scope missing');
  return r;
}
export function guestCloudHeld(kv: KeyValueStore): boolean {
  try { const r = readAccountRoot(kv); return r.disabled || r.holdGuest || r.guestLinked || r.scope !== null; } catch { return true; }
}
/** Caller holds the shared storage lock. A failed write must prevent a deletion request. */
export function markCloudDisabled(kv: KeyValueStore): boolean {
  try {
    const r = readAccountRoot(kv), selection = r.selection;
    if (selection) {
      if (selection.local.scope === null) {
        // Guest removal may have stopped halfway. Restore the complete playable copy before dropping recovery;
        // any failed key operation leaves the selection durable for a retry.
        if (!selection.guest) return false;
        for (const key of kv.keys?.() ?? []) if (isGuestKey(key) && !(key in selection.guest)) kv.remove(key);
        for (const [key, value] of Object.entries(selection.guest)) kv.set(key, value);
        const settings = decodeSettings(kv.get(KEYS.settings), defaultSettings()); settings.inputPreferences = selection.local.preferences;
        kv.set(KEYS.settings, encodeSettings(settings)); r.guestGeneration = selection.local.generation;
      } else {
        const env = r.accounts[selection.local.scope]; if (!env) return false;
        const { collection, preferences, activeId, generation } = clone(selection.local);
        Object.assign(env, { collection, preferences, activeId, generation, dirty: !collectionsEqual(collection, env.base) });
      }
    }
    if (!r.disabled || !r.holdGuest || selection) {
      r.disabled = true; r.holdGuest = true; delete r.selection; kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));
    }
    return true;
  } catch { return false; }
}

/** The scope and epoch a request leaves with; see `disableCloudAt`. */
export interface AccountPosition { scope: string | null; epoch: number }
export function accountPosition(kv: KeyValueStore): AccountPosition { const { scope, epoch } = readAccountRoot(kv); return { scope, epoch }; }
/**
 * Disables the cloud after a deletion answer, but only while the device is still where the request started: another tab
 * may have signed out or switched account meanwhile, and that scope was not deleted. Caller holds the shared storage lock.
 */
export function disableCloudAt(kv: KeyValueStore, at: AccountPosition): boolean {
  const current = accountPosition(kv);
  return current.scope === at.scope && current.epoch === at.epoch ? markCloudDisabled(kv) : false;
}
/** Stops the guest save from syncing for good on this device. Throws when the stored state is unreadable. Caller holds the shared storage lock. */
export function holdGuestCloud(kv: KeyValueStore): void {
  const r = readAccountRoot(kv);
  if (!r.holdGuest) { r.holdGuest = true; kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r)); }
}
