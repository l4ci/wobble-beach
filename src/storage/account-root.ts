import { normalizeCollection } from './account-protocol';
import { PROTECTED_PROFILE_FIELDS, type AccountCollection } from '@wobble/shared/protocol';
import { decodeInputPreferences, reduceInputPreferences, type InputCapabilities, type InputPreferences } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import type { KeyValueStore } from './kv-repository';
import { KEYS } from './keys';
import { docKey, parseDocKey } from './doc-keys';
import { fromDocs, toDocs } from './sync-docs';
import { decodeProfiles } from './profile-codec';
import { DIFF } from '../config/difficulty';

/**
 * The stored account and cloud state of this device (`bv.accounts.v1`), its validation, and the transitions other layers
 * trigger: guest holds, cloud disabling, account activation, sign-out, active save transitions and the staged recovery selection.
 * `AccountRepository` keeps locking, pinned scope and hydration fencing; the in-write commits of save data are here too.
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
 * may have signed out or switched account meanwhile, and that scope was not deleted. Null means the device moved on and
 * nothing was written; otherwise the result of `markCloudDisabled`. Caller holds the shared storage lock.
 */
export function disableCloudAt(kv: KeyValueStore, at: AccountPosition): boolean | null {
  const current = accountPosition(kv);
  return current.scope === at.scope && current.epoch === at.epoch ? markCloudDisabled(kv) : null;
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
const STATS_PROTECTED = PROTECTED_PROFILE_FIELDS.filter(k => k !== 'inventory');
/**
 * `local` with the protected fields (`PROTECTED_PROFILE_FIELDS`) of `reply` in every `profile:`/`stats:` document that is
 * still as it was `sent`: `inventory` of the profile, the rest of the stats, a field absent in the reply absent here too. A
 * document changed since the push keeps its own values and goes out with the next push.
 */
function adoptProtected(local: AccountCollection, sent: AccountCollection, reply: AccountCollection): AccountCollection {
  const was = new Map(sent.map(d => [d.key, JSON.stringify(d.body)])), server = new Map(reply.map(d => [d.key, d.body]));
  const next = local.map(d => {
    const kind = parseDocKey(d.key)?.kind, theirs = server.get(d.key);
    if ((kind !== 'profile' && kind !== 'stats') || d.body === null || !theirs || was.get(d.key) !== JSON.stringify(d.body)) return d;
    const body = { ...d.body } as Record<string, unknown>, from = theirs as Record<string, unknown>;
    for (const k of kind === 'profile' ? ['inventory'] : STATS_PROTECTED) { if (k in from) body[k] = clone(from[k]); else delete body[k]; }
    return { ...d, body } as typeof d;
  });
  return normalizeCollection(next) ?? local;
}
/**
 * The server took a push: `collection` is the new base. The outbox stays dirty when the save moved on since. `live`: the reply
 * said the server owns the economy (#1347 T9), so its protected fields replace the local ones in the documents `sent` unchanged.
 */
export function acknowledgePush(kv: KeyValueStore, at: AccountPosition, collection: AccountCollection, revision: number, live?: { sent: AccountCollection }): boolean {
  return changeScope(kv, at, (_r, e) => {
    if (revision < e.revision) return false;
    if (live) {
      const adopted = adoptProtected(e.collection, live.sent, collection);
      if (!collectionsEqual(adopted, e.collection)) { e.collection = adopted; e.generation++; }
    }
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

export const freshPreferences = (): InputPreferences => ({ version: 2, choices: {}, recovery: {}, deleted: [] });
/** 53-bit string hash (cyrb53): identifies the guest collection a device last linked or signed out with. */
export function guestHash(c: AccountCollection): string {
  const text = JSON.stringify(c); let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const ch = text.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}
export function guestSaveKeys(kv: KeyValueStore, genId: () => string): Record<string, string> {
  const raw: Record<string, string> = {};
  const identities = kv.get(KEYS.identities); if (identities !== null) raw[KEYS.identities] = identities;
  const profiles = decodeProfiles(identities, null, genId).profiles;
  const keys = new Set([...(kv.keys?.() ?? []), ...profiles.map(p => KEYS.stats(p.id)), ...[...DIFF.keys()].map(KEYS.streak)]);
  for (const key of keys) if (/^bv\.(stats|streak)\./.test(key)) { const value = kv.get(key); if (value !== null) raw[key] = value; }
  const active = kv.get(KEYS.activeProfile); if (active !== null) raw[KEYS.activeProfile] = active;
  return raw;
}
export function captureGuestSave(kv: KeyValueStore, genId: () => string, epoch: number): LocalCapture {
  const raw = guestSaveKeys(kv, genId);
  return { collection: normalizeCollection(toDocs(raw, 0))!, preferences: decodeSettings(kv.get(KEYS.settings), defaultSettings()).inputPreferences,
    activeId: kv.get(KEYS.activeProfile) || null, scope: null, epoch, generation: readAccountRoot(kv).guestGeneration ?? 0 };
}

export type AccountActivation = { accountId: string; collection: AccountCollection; revision: number; deviceToken: string; capture: LocalCapture; transferPreferences: boolean; reactivate?: boolean; dropGuest?: boolean };
/** Activates a captured save atomically. Caller holds the shared storage lock; throws on storage failure. */
export function activateAccount(kv: KeyValueStore, at: AccountPosition, a: AccountActivation, context: { genId(): string; caps: InputCapabilities | null; inputMigrationFailed: boolean }): AccountPosition | false {
  const r = readAccountRoot(kv); if (r.scope !== at.scope || r.epoch !== at.epoch || a.capture.scope !== at.scope || a.capture.epoch !== at.epoch || context.inputMigrationFailed) return false;
  if (r.disabled && (!a.reactivate || a.deviceToken === kv.get(KEYS.syncToken) || Object.values(r.accounts).some(e => e.deviceToken === a.deviceToken))) return false;
  const current = r.selection?.local ?? (at.scope === null ? captureGuestSave(kv, context.genId, at.epoch) : r.accounts[at.scope]!);
  if (current.preferences.version !== 2 || !collectionsEqual(current.collection, a.capture.collection) || (at.scope !== null && current.generation !== a.capture.generation)) return false;
  const collection = normalizeCollection(a.collection); if (!collection || !Number.isSafeInteger(a.revision) || a.revision < 1) return false;
  if (r.selection && r.selection.accountId !== a.accountId) return false;
  // Direct callers also stage before removing guest keys. The server path staged before select.
  if (a.dropGuest && a.capture.scope === null && !r.selection) {
    r.selection = { accountId: a.accountId, local: clone(a.capture), other: collection, guest: guestSaveKeys(kv, context.genId) }; kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));
  }
  const old = Object.prototype.hasOwnProperty.call(r.accounts, a.accountId) ? r.accounts[a.accountId] : undefined;
  const preferences = clone(old?.preferences ?? (a.transferPreferences ? current.preferences : freshPreferences()));
  invalidate(preferences, old?.collection ?? [], collection);
  if (preferences.version !== 2) {
    // A dormant account saved before single-device selection; never reuse it unconverted.
    if (!context.caps) return false;
    Object.assign(preferences, reduceInputPreferences(preferences, context.caps));
  }
  const ids = liveProfileIds(collection);
  const activeId = ids.includes(current.activeId ?? '') ? current.activeId : ids[0] ?? null;
  Object.defineProperty(r.accounts, a.accountId, { value: { collection, base: collection, revision: a.revision, dirty: false, generation: (old?.generation ?? 0) + 1, preferences, activeId, deviceToken: a.deviceToken, conflicts: a.accountId === at.scope ? [] : old?.conflicts ?? [] }, enumerable: true, writable: true, configurable: true });
  if (a.reactivate) r.disabled = false;
  if (r.accountDevices) delete r.accountDevices[a.accountId];
  const dropsGuest = (a.dropGuest || r.selection?.dropGuest) && a.capture.scope === null;
  // Keep the old scope and both staged candidates until every guest-key operation succeeded.
  // Even an interruption halfway through deletion leaves the full guest save in the pending selection.
  if (dropsGuest) dropGuestSave(kv, context.genId, r.selection?.guest ?? undefined);
  else if (r.selection?.guest) for (const [key, value] of Object.entries(r.selection.guest)) kv.set(key, value);
  if (a.capture.scope === null) r.guestGeneration = Math.max(r.guestGeneration ?? 0, r.selection?.local.generation ?? a.capture.generation) + 1;
  setGuestBaseline(kv, context.genId, at.epoch, r, a.accountId);
  r.signedOut = false;
  r.scope = a.accountId; r.epoch++; r.holdGuest = true; r.guestLinked = r.guestLinked || a.deviceToken === kv.get(KEYS.syncToken);
  delete r.selection;
  kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));
  return { scope: r.scope, epoch: r.epoch };
}

/** Forgets the active envelope and retains its device binding. Null means no change; false means refused.
 * Caller holds the shared storage lock. Fence repository writes before attempting storage, including on failure. */
export function signOutAccount(kv: KeyValueStore, at: AccountPosition, context: { genId(): string; fenceWrites(): void }): AccountPosition | false | null {
  const r = readAccountRoot(kv); if (r.scope !== at.scope || r.epoch !== at.epoch) return false;
  // Deletion/revocation keeps its separate durable fence and local-copy behavior.
  if (r.selection) return false;
  if (r.disabled || r.scope === null) return null;
  context.fenceWrites();
  r.accountDevices ??= {};
  Object.defineProperty(r.accountDevices, r.scope, { value: r.accounts[r.scope]!.deviceToken, enumerable: true, configurable: true, writable: true });
  setGuestBaseline(kv, context.genId, at.epoch, r, r.scope);
  delete r.accounts[r.scope]; r.scope = null; r.epoch++; r.signedOut = true;
  r.holdGuest = r.guestLinked;
  kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));
  return { scope: null, epoch: r.epoch };
}
function setGuestBaseline(kv: KeyValueStore, genId: () => string, epoch: number, r: AccountRoot, accountId: string): void {
  r.guestBaselines ??= {};
  Object.defineProperty(r.guestBaselines, accountId, { value: guestHash(captureGuestSave(kv, genId, epoch).collection), enumerable: true, configurable: true, writable: true });
}
/** Removes the guest save of this device. Identities stay as an empty list, so the legacy migration never runs again. */
function dropGuestSave(kv: KeyValueStore, genId: () => string, original?: Record<string, string>): void {
  const ids = decodeProfiles(kv.get(KEYS.identities), null, genId).profiles.map(p => p.id);
  kv.set(KEYS.identities, '[]'); kv.remove(KEYS.activeProfile);
  const keys = new Set([...Object.keys(original ?? {}).filter(key => /^bv\.(stats|streak)\./.test(key)), ...(kv.keys?.() ?? []).filter(key => /^bv\.(stats|streak)\./.test(key)), ...ids.map(KEYS.stats), ...[...DIFF.keys()].map(KEYS.streak)]);
  for (const key of keys) kv.remove(key);
}

/**
 * Applies `change` to the root of the position `at` (account scope or guest) and persists it. Refuses (false, nothing written)
 * when the device left that scope or epoch meanwhile, or when `change` returns false; `unchanged` skips the write of a no-op.
 * Caller holds the shared storage lock.
 */
function changeRoot<T extends string | boolean>(kv: KeyValueStore, at: AccountPosition, change: (r: AccountRoot) => T | false, unchanged: () => boolean = () => false): T | false {
  const r = readAccountRoot(kv);
  if (r.scope !== at.scope || r.epoch !== at.epoch) return false;
  const result = change(r); if (result === false) return false;
  if (!unchanged()) kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r)); return result;
}
/** Persists both candidates (this device's save and the account's) before any destructive request; the same request joins, another is refused. */
export function stageSelection(kv: KeyValueStore, at: AccountPosition, accountId: string, local: LocalCapture, other: AccountCollection | null, genId: () => string): 'created' | 'joined' | false {
  let already = false;
  return changeRoot<'created' | 'joined'>(kv, at, r => {
    if (local.scope !== at.scope || local.epoch !== at.epoch) return false;
    if (r.selection) {
      if (r.selection.accountId !== accountId || !collectionsEqual(r.selection.local.collection, local.collection)) return false;
      already = r.selection.shared === true; r.selection.shared = true; return 'joined';
    }
    const current = at.scope === null ? captureGuestSave(kv, genId, at.epoch) : r.accounts[at.scope];
    if (!current || !collectionsEqual(current.collection, local.collection) || current.generation !== local.generation) return false;
    r.selection = { accountId, local: clone(local), other: clone(other), guest: at.scope === null ? guestSaveKeys(kv, genId) : null };
    return 'created';
  }, () => already);
}
/** Settles the interrupted pair before offering a third save that another device wrote meanwhile. */
export function advanceSelection(kv: KeyValueStore, at: AccountPosition, keep: 'local' | 'other', next: AccountCollection): boolean {
  return changeRoot<boolean>(kv, at, r => {
    const selection = r.selection; if (!selection) return false;
    if (keep === 'other') {
      selection.local.collection = selection.other ?? [];
      selection.local.preferences = clone(r.accounts[selection.accountId]?.preferences ?? freshPreferences());
      selection.local.activeId = liveProfileIds(selection.local.collection)[0] ?? null;
      selection.local.generation++;
      selection.dropGuest = selection.local.scope === null;
      if (selection.local.scope === null) {
        const map = fromDocs(selection.local.collection); map[KEYS.activeProfile] = selection.local.activeId ?? '';
        selection.guest = Object.fromEntries(Object.entries(map).filter(([key]) => isGuestKey(key)));
      }
    }
    selection.other = next; return true;
  });
}
/** A stale server revision did not commit anything; only then may the staged candidates be discarded. */
export function cancelSelection(kv: KeyValueStore, at: AccountPosition, local: LocalCapture): boolean {
  return changeRoot<boolean>(kv, at, r => {
    if (!r.selection || r.selection.shared || JSON.stringify(r.selection.local) !== JSON.stringify(local)) return false;
    delete r.selection; return true;
  });
}
const persistRoot = (kv: KeyValueStore, r: AccountRoot): void => kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));
/** Folds a save made through the repository into the staged local candidate while a recovery selection is pending. `r` is the root read before the write ran. */
export function commitSelectionWrite(kv: KeyValueStore, r: AccountRoot, map: Record<string, string>): LocalCapture | false {
  const selection = r.selection; if (!selection) return false;
  const collection = normalizeCollection(toDocs(map, 0)); if (!collection) return false;
  for (const doc of selection.local.collection) if (doc.body === null && !collection.some(next => next.key === doc.key)) collection.push(doc);
  selection.local.collection = normalizeCollection(collection)!;
  selection.local.preferences = decodeSettings(map[KEYS.settings] ?? null, defaultSettings()).inputPreferences;
  selection.local.activeId = map[KEYS.activeProfile] || null; selection.local.generation++;
  if (selection.guest) selection.guest = Object.fromEntries(Object.entries(map).filter(([key]) => isGuestKey(key)));
  persistRoot(kv, r); return selection.local;
}
/** Reserves the next guest generation before guest keys change: a failed root write applies no guest edit. */
export function reserveGuestGeneration(kv: KeyValueStore, r: AccountRoot): number {
  r.guestGeneration = (r.guestGeneration ?? 0) + 1; persistRoot(kv, r); return r.guestGeneration;
}
export type AccountWriteCommit = { conflict: true; id: string; attempted: AccountCollection } | { conflict: false; before: AccountCollection; collection: AccountCollection; generation: number };
/** Folds a save made through the repository into the active account's envelope, or parks it as a durable alternative. `baseline` is what this tab last loaded. */
export function commitAccountWrite(kv: KeyValueStore, r: AccountRoot, scope: string, pendingId: string | null, map: Record<string, string>, baseline: AccountCollection, genId: () => string): AccountWriteCommit | false {
  const e = r.accounts[scope]; if (!e) return false;
  const pending = e.conflicts.find(c => c.id === pendingId);
  const own = pending ? { ...e, collection: pending.collection } : e;
  const before = own.collection;
  const projected = toDocs(map, 0);
  // Whole-collection snapshots may carry old tombstones. A settings/input save must not drop them and invent a dirty version.
  for (const doc of own.collection) if (doc.body === null && !projected.some(next => next.key === doc.key)) projected.push(doc);
  const collection = normalizeCollection(projected); if (!collection) return false;
  const oldDocs = new Map(own.collection.map(doc => [doc.key, JSON.stringify(doc.body)]));
  const base = new Map(baseline.map(doc => [doc.key, JSON.stringify(doc.body)]));
  const nextDocs = new Map(collection.map(doc => [doc.key, JSON.stringify(doc.body)]));
  const touched = [...new Set([...oldDocs.keys(), ...nextDocs.keys()])].filter(key => oldDocs.get(key) !== nextDocs.get(key));
  e.preferences = decodeSettings(map[KEYS.settings] ?? null, defaultSettings()).inputPreferences;
  e.activeId = map[KEYS.activeProfile] || null;
  // A stale match result is a durable alternative, never a silent overwrite or a failed-save toast.
  if (pending || touched.some(key => oldDocs.get(key) !== base.get(key))) {
    const touchedKeys = new Set(touched);
    const attempted = pending ? collection : normalizeCollection([...baseline.filter(doc => !touchedKeys.has(doc.key)), ...collection.filter(doc => touchedKeys.has(doc.key))])!;
    const id = pending?.id ?? `${genId()}-${e.generation}`;
    if (pending) pending.collection = attempted;
    else e.conflicts.push({ id, collection: attempted });
    e.generation++; persistRoot(kv, r); return { conflict: true, id, attempted };
  }
  if (!collectionsEqual(collection, e.collection)) { e.collection = collection; e.generation++; e.dirty = !collectionsEqual(collection, e.base); }
  persistRoot(kv, r); return { conflict: false, before, collection, generation: e.generation };
}
