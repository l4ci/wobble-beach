import { normalizeCollection } from './account-protocol';
import type { AccountCollection } from '@wobble/shared/protocol';
import { decodeInputPreferences, type InputPreferences } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';
import { docKey, parseDocKey } from './doc-keys';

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
/** Live cloud flags only; unlike the repository's pinned position, these follow writes from other tabs. */
export function accountCloudState(kv: KeyValueStore): Pick<AccountRoot, 'scope' | 'epoch' | 'disabled' | 'holdGuest' | 'guestLinked'> {
  const { scope, epoch, disabled, holdGuest, guestLinked } = readAccountRoot(kv);
  return { scope, epoch, disabled, holdGuest, guestLinked };
}
/** The staged recovery pair, if any. Reading never consumes or changes it. */
export function pendingAccountSelection(kv: KeyValueStore): PendingSelection | undefined { return readAccountRoot(kv).selection; }
/** The bearer offered for identity discovery; disabled cloud state must never supply one. */
export function currentAccountDeviceToken(kv: KeyValueStore): string | null {
  const root = readAccountRoot(kv); if (root.disabled) return null;
  return (root.scope === null ? null : root.accounts[root.scope]?.deviceToken) ?? kv.get(KEYS.syncToken);
}
/** Reuse this account's binding before considering a guest device that has never linked. */
export function accountDeviceToken(kv: KeyValueStore, accountId: string): string | null {
  const root = readAccountRoot(kv);
  return Object.prototype.hasOwnProperty.call(root.accounts, accountId) ? root.accounts[accountId]!.deviceToken : root.accountDevices?.[accountId] ?? (root.guestLinked ? null : kv.get(KEYS.syncToken));
}
export function hasAccountDevice(kv: KeyValueStore, accountId: string): boolean {
  return Object.prototype.hasOwnProperty.call(readAccountRoot(kv).accountDevices ?? {}, accountId);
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

/** Ids der lebenden (nicht gelöschten) Profildokumente, in Sammlungsreihenfolge. */
export function liveProfileIds(collection: AccountCollection): string[] {
  return collection.flatMap(d => { const k = parseDocKey(d.key); return k?.kind === 'profile' && d.body !== null ? [k.id] : []; });
}
/** Marks the profiles that `after` dropped as deleted in the input preferences and forgets their choices. */
export function invalidate(preferences: InputPreferences, before: AccountCollection, after: AccountCollection): void {
  const current = new Set(liveProfileIds(after));
  for (const id of liveProfileIds(before)) if (!current.has(id)) {
    const key = docKey.profile(id);
    delete preferences.choices[key]; delete preferences.recovery[key];
    if (!preferences.deleted.includes(key)) preferences.deleted.push(key);
  }
}

/**
 * Applies `change` to the envelope of the account scope `at` and persists the root. Refuses (false, nothing written)
 * when the device left that scope or epoch meanwhile, or when `change` returns false. Caller holds the shared storage lock.
 */
function changeScope(kv: KeyValueStore, at: AccountPosition, change: (r: AccountRoot, e: AccountEnvelope) => boolean): boolean {
  const r = readAccountRoot(kv);
  if (at.scope === null || r.scope !== at.scope || r.epoch !== at.epoch) return false;
  const e = r.accounts[at.scope]; if (!e || !change(r, e)) return false;
  kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r)); return true;
}
const firstLive = (e: AccountEnvelope): void => { const ids = liveProfileIds(e.collection); if (!ids.includes(e.activeId ?? '')) e.activeId = ids[0] ?? null; };
/** The server took a push: `collection` is the new base. The outbox stays dirty when the save moved on since. */
export function acknowledgePush(kv: KeyValueStore, at: AccountPosition, collection: AccountCollection, revision: number): boolean {
  return changeScope(kv, at, (_r, e) => {
    if (revision < e.revision) return false;
    e.base = collection; e.revision = revision; e.dirty = !collectionsEqual(e.collection, collection); return true;
  });
}
/** Replaces a clean save with a newer account save from another device; the epoch moves so readers reload. */
export function adoptIncoming(kv: KeyValueStore, at: AccountPosition, collection: AccountCollection, revision: number, generation: number): boolean {
  return changeScope(kv, at, (r, e) => {
    if (e.dirty || e.conflicts.length || e.generation !== generation || revision < e.revision) return false;
    const normalized = normalizeCollection(collection); if (!normalized) return false;
    invalidate(e.preferences, e.collection, normalized); e.collection = normalized; e.base = normalized; e.revision = revision; e.generation++;
    firstLive(e); r.epoch++; return true;
  });
}
/** Settles a stale result of another tab: `other` replaces the save, `local` keeps it; the losing collection is gone either way. */
export function resolveTabConflict(kv: KeyValueStore, at: AccountPosition, id: string, keep: 'local' | 'other', generation: number): boolean {
  return changeScope(kv, at, (r, e) => {
    const i = e.conflicts.findIndex(c => c.id === id);
    if (i < 0 || e.generation !== generation) return false;
    const other = e.conflicts.splice(i, 1)[0]; if (!other) return false;
    if (keep === 'other') {
      invalidate(e.preferences, e.collection, other.collection);
      e.collection = other.collection; e.dirty = !collectionsEqual(e.collection, e.base);
      firstLive(e); r.epoch++;
    }
    e.generation++; return true;
  });
}
