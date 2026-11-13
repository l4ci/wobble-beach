import { newProfileStats as newStatsFallback } from '../profile/model';
import { KvRepository, type KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import { normalizeCollection } from './account-protocol';
import type { AccountCollection } from '@wobble/shared/protocol';
import { decodeInputPreferences, reduceInputPreferences, type InputPreferences, type InputCapabilities, type InputSelection } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import { fromDocs, toDocs, projectProfile } from './sync-docs';
import { decodeProfiles } from './profile-codec';
import { DIFF } from '../config/difficulty';
import { KEYS } from './keys';
import { docKey, parseDocKey } from './doc-keys';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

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
const freshPreferences = (): InputPreferences => ({ version: 2, choices: {}, recovery: {}, deleted: [] });
export const collectionsEqual = (a: AccountCollection, b: AccountCollection): boolean => JSON.stringify(a) === JSON.stringify(b);
export type SaveResolution = 'equal' | 'adopt-local' | 'adopt-account' | 'conflict';
const hasData = (c: AccountCollection): boolean => c.some(doc => doc.body !== null);
/**
 * How a device save and the account save meet. `dirty`: the device save holds changes the account never saw
 * (always true for a save that is not yet linked to this account). Equal saves acknowledge, an empty side takes
 * the other, a device without changes takes the account; only two saves with data and changes need the player.
 */
export function resolveSaves(local: AccountCollection, account: AccountCollection | null, dirty: boolean): SaveResolution {
  if (account === null) return 'adopt-local';
  if (collectionsEqual(local, account)) return 'equal';
  if (!hasData(account)) return 'adopt-local';
  if (!hasData(local)) return 'adopt-account';
  if (!dirty) return 'adopt-account';
  return 'conflict';
}
/** 53-bit string hash (cyrb53): identifies the guest collection a device last linked or signed out with. */
function guestHash(c: AccountCollection): string {
  const text = JSON.stringify(c); let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) { const ch = text.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length}:${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const isGuestKey = (key: string): boolean => key === KEYS.identities || key === KEYS.activeProfile || /^bv\.(stats|streak)\./.test(key);
const bad: SaveResult = { ok: false, reason: 'local' };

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
/** Ids der lebenden (nicht gelöschten) Profildokumente, in Sammlungsreihenfolge. */
function liveProfileIds(collection: AccountCollection): string[] {
  return collection.flatMap(d => { const k = parseDocKey(d.key); return k?.kind === 'profile' && d.body !== null ? [k.id] : []; });
}
function invalidate(preferences: InputPreferences, before: AccountCollection, after: AccountCollection): void {
  const current = new Set(liveProfileIds(after));
  for (const id of liveProfileIds(before)) if (!current.has(id)) {
    const key = docKey.profile(id);
    delete preferences.choices[key]; delete preferences.recovery[key];
    if (!preferences.deleted.includes(key)) preferences.deleted.push(key);
  }
}
interface Deps { guest: LockableSaveRepository; kv: KeyValueStore; exclusive<T>(fn: () => Promise<T>): Promise<T>; genId(): string; onWrite(): void }

/** Collection, revision/outbox, selected identity and its local input map share a single atomic commit. */
export class AccountRepository implements SaveRepository {
  private pinnedScope: string | null = null;
  private pinnedEpoch = -1;
  private writable = true;
  private inputMigrationFailed = false;
  /** Capabilities of this device, known once input migration ran; dormant accounts are reduced with them on activation. */
  private caps: InputCapabilities | null = null;
  private profilesBefore = new Map<string, string>();
  private baseline: AccountCollection = [];
  private baselineGeneration = 0;
  private pendingId: string | null = null;
  constructor(private readonly d: Deps) {
    try {
      const r = readAccountRoot(d.kv); this.pinnedScope = r.scope; this.pinnedEpoch = r.epoch;
      const local = r.selection?.local ?? (r.scope === null ? this.guestCapture() : r.accounts[r.scope]);
      this.baseline = clone(local.collection); this.baselineGeneration = local.generation;
    } catch { this.writable = false; }
  }
  get scope(): string | null { return this.pinnedScope; }
  get epoch(): number { return this.pinnedEpoch; }
  private matches(r: AccountRoot): boolean { return r.scope === this.scope && r.epoch === this.epoch; }
  state(): AccountEnvelope | null { const r = readAccountRoot(this.d.kv); return this.scope === null ? null : clone(r.accounts[this.scope] ?? null); }
  root(): AccountRoot { return readAccountRoot(this.d.kv); }
  acknowledgeHydration(scope: string | null, epoch: number, generation?: number): boolean {
    try {
      const r = this.root(), local = r.selection?.local ?? (scope === null ? null : r.accounts[scope]);
      if (scope !== this.scope || epoch !== this.epoch || !this.matches(r) || (generation !== undefined && local?.generation !== generation)) return false;
      this.writable = true; this.baseline = clone(local?.collection ?? []); this.baselineGeneration = local?.generation ?? 0; return true;
    } catch { return false; }
  }
  refreshScope(): boolean {
    const r = this.root(); if (this.matches(r)) return false;
    this.pinnedScope = r.scope; this.pinnedEpoch = r.epoch; this.writable = false; return true;
  }
  unreadChanges(): boolean {
    const selection = this.root().selection;
    if (selection) return selection.local.generation !== this.baselineGeneration || !collectionsEqual(selection.local.collection, normalizeCollection(this.baseline)!);
    if (this.scope === null) return false;
    const state = this.state(); return !!state && !collectionsEqual(state.collection, normalizeCollection(this.baseline)!);
  }
  fenceWrites(): void { this.writable = false; }
  private persist(r: AccountRoot): void { this.d.kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r)); }
  inputsReady(): boolean {
    try { return !this.inputMigrationFailed && (this.scope === null ? decodeSettings(this.d.kv.get(KEYS.settings), defaultSettings()).inputPreferences.version : this.state()?.preferences.version) === 2; } catch { return false; }
  }
  disableCloud(): Promise<boolean> { return this.d.exclusive(async () => markCloudDisabled(this.d.kv)); }
  async hold(): Promise<void> { await this.d.exclusive(async () => { const r = this.root(); if (!r.holdGuest) { r.holdGuest = true; this.persist(r); } }); }
  private guestKeys(): Record<string, string> {
    const raw: Record<string, string> = {};
    const identities = this.d.kv.get(KEYS.identities); if (identities !== null) raw[KEYS.identities] = identities;
    const profiles = decodeProfiles(identities, null, this.d.genId).profiles;
    const keys = new Set([...(this.d.kv.keys?.() ?? []), ...profiles.map(p => KEYS.stats(p.id)), ...[...DIFF.keys()].map(KEYS.streak)]);
    for (const key of keys) if (/^bv\.(stats|streak)\./.test(key)) { const value = this.d.kv.get(key); if (value !== null) raw[key] = value; }
    const active = this.d.kv.get(KEYS.activeProfile); if (active !== null) raw[KEYS.activeProfile] = active;
    return raw;
  }
  private guestCapture(): LocalCapture {
    const raw = this.guestKeys();
    return { collection: normalizeCollection(toDocs(raw, 0))!, preferences: decodeSettings(this.d.kv.get(KEYS.settings), defaultSettings()).inputPreferences,
      activeId: this.d.kv.get(KEYS.activeProfile) || null, scope: null, epoch: this.epoch, generation: this.root().guestGeneration ?? 0 };
  }
  capture(): Promise<LocalCapture> {
    return this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r)) throw new Error('scope changed');
      if (r.selection) return clone(r.selection.local);
      if (this.scope === null) return this.guestCapture();
      const e = r.accounts[this.scope];
      return clone({ collection: e.collection, preferences: e.preferences, activeId: e.activeId, scope: this.scope, epoch: this.epoch, generation: e.generation });
    });
  }
  /** Persist both candidates before any destructive request; a full disk prevents the request. */
  async stageSelection(accountId: string, local: LocalCapture, other: AccountCollection | null): Promise<'created' | 'joined' | false> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r) || local.scope !== this.scope || local.epoch !== this.epoch) return false;
      if (r.selection) {
        if (r.selection.accountId !== accountId || !collectionsEqual(r.selection.local.collection, local.collection)) return false;
        if (!r.selection.shared) { r.selection.shared = true; this.persist(r); }
        return 'joined';
      }
      const current = this.scope === null ? this.guestCapture() : r.accounts[this.scope];
      if (!collectionsEqual(current.collection, local.collection) || current.generation !== local.generation) return false;
      r.selection = { accountId, local: clone(local), other: clone(other), guest: this.scope === null ? this.guestKeys() : null };
      this.persist(r); return 'created';
    }); } catch { return false; }
  }
  /** Settle the interrupted pair before offering a third save that another device wrote meanwhile. */
  async advanceSelection(keep: 'local' | 'other', next: AccountCollection): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(), selection = r.selection; if (!this.matches(r) || !selection) return false;
      if (keep === 'other') {
        selection.local.collection = selection.other ?? [];
        selection.local.preferences = clone(r.accounts[selection.accountId]?.preferences ?? freshPreferences());
        selection.local.activeId = liveProfileIds(selection.local.collection)[0] ?? null;
        selection.local.generation++;
        selection.dropGuest = selection.local.scope === null;
        if (selection.local.scope === null) {
          const { map } = this.virtual(selection.local);
          selection.guest = Object.fromEntries(Object.entries(map).filter(([key]) => isGuestKey(key)));
        }
      }
      selection.other = next; this.persist(r); return true;
    }); } catch { return false; }
  }
  /** A stale server revision did not commit anything; only then may the staged candidates be discarded. */
  async cancelSelection(local: LocalCapture): Promise<void> {
    try { await this.d.exclusive(async () => { const r = this.root(); if (!this.matches(r) || !r.selection || r.selection.shared || JSON.stringify(r.selection.local) !== JSON.stringify(local)) return; delete r.selection; this.persist(r); }); } catch { /* Retain recovery data if cleanup fails. */ }
  }
  async activate(a: { accountId: string; collection: AccountCollection; revision: number; deviceToken: string; capture: LocalCapture; transferPreferences: boolean; reactivate?: boolean; dropGuest?: boolean }): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r) || a.capture.scope !== this.scope || a.capture.epoch !== this.epoch || this.inputMigrationFailed) return false;
      if (r.disabled && (!a.reactivate || a.deviceToken === this.d.kv.get(KEYS.syncToken) || Object.values(r.accounts).some(e => e.deviceToken === a.deviceToken))) return false;
      const current = r.selection?.local ?? (this.scope === null ? this.guestCapture() : r.accounts[this.scope]);
      if (current.preferences.version !== 2 || !collectionsEqual(current.collection, a.capture.collection) || (this.scope !== null && current.generation !== a.capture.generation)) return false;
      const collection = normalizeCollection(a.collection); if (!collection || !Number.isSafeInteger(a.revision) || a.revision < 1) return false;
      if (r.selection && r.selection.accountId !== a.accountId) return false;
      // Direct callers also stage before removing guest keys. The server path staged before select.
      if (a.dropGuest && a.capture.scope === null && !r.selection) {
        r.selection = { accountId: a.accountId, local: clone(a.capture), other: collection, guest: this.guestKeys() }; this.persist(r);
      }
      const old = Object.prototype.hasOwnProperty.call(r.accounts, a.accountId) ? r.accounts[a.accountId] : undefined;
      const preferences = clone(old?.preferences ?? (a.transferPreferences ? current.preferences : freshPreferences()));
      invalidate(preferences, old?.collection ?? [], collection);
      if (preferences.version !== 2) {
        // A dormant account saved before single-device selection; never reuse it unconverted.
        if (!this.caps) return false;
        Object.assign(preferences, reduceInputPreferences(preferences, this.caps));
      }
      const ids = liveProfileIds(collection);
      const activeId = ids.includes(current.activeId ?? '') ? current.activeId : ids[0] ?? null;
      Object.defineProperty(r.accounts, a.accountId, { value: { collection, base: collection, revision: a.revision, dirty: false, generation: (old?.generation ?? 0) + 1, preferences, activeId, deviceToken: a.deviceToken, conflicts: a.accountId === this.scope ? [] : old?.conflicts ?? [] }, enumerable: true, writable: true, configurable: true });
      if (a.reactivate) r.disabled = false;
      if (r.accountDevices) delete r.accountDevices[a.accountId];
      const dropsGuest = (a.dropGuest || r.selection?.dropGuest) && a.capture.scope === null;
      // Keep the old scope and both staged candidates until every guest-key operation succeeded.
      // Even an interruption halfway through deletion leaves the full guest save in the pending selection.
      if (dropsGuest) this.dropGuestSave(r.selection?.guest ?? undefined);
      else if (r.selection?.guest) for (const [key, value] of Object.entries(r.selection.guest)) this.d.kv.set(key, value);
      if (a.capture.scope === null) r.guestGeneration = Math.max(r.guestGeneration ?? 0, r.selection?.local.generation ?? a.capture.generation) + 1;
      this.setGuestBaseline(r, a.accountId);
      r.signedOut = false;
      r.scope = a.accountId; r.epoch++; r.holdGuest = true; r.guestLinked = r.guestLinked || a.deviceToken === this.d.kv.get(KEYS.syncToken);
      delete r.selection;
      this.persist(r); this.pinnedScope = r.scope; this.pinnedEpoch = r.epoch; this.writable = false; this.pendingId = null;
      return true;
    }); } catch { return false; }
  }
  /** Forget gameplay data atomically, retaining only the device binding needed to fetch the account again. */
  async signOut(): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r)) return false;
      // Deletion/revocation keeps its separate durable fence and local-copy behavior.
      if (r.selection) return false;
      if (r.disabled || r.scope === null) return true;
      this.fenceWrites();
      r.accountDevices ??= {};
      Object.defineProperty(r.accountDevices, r.scope, { value: r.accounts[r.scope].deviceToken, enumerable: true, configurable: true, writable: true });
      this.setGuestBaseline(r, r.scope);
      delete r.accounts[r.scope]; r.scope = null; r.epoch++; r.signedOut = true;
      r.holdGuest = r.guestLinked;
      this.persist(r); this.pinnedScope = null; this.pinnedEpoch = r.epoch; this.pendingId = null; this.baseline = [];
      return true;
    }); } catch { return false; }
  }
  private setGuestBaseline(r: AccountRoot, accountId: string): void {
    r.guestBaselines ??= {};
    Object.defineProperty(r.guestBaselines, accountId, { value: guestHash(this.guestCapture().collection), enumerable: true, configurable: true, writable: true });
  }
  /** True when the guest save differs from the one this device last linked to or signed out of `accountId` with; unknown counts as changed. */
  guestChangedSince(accountId: string, guest: AccountCollection): boolean {
    try { const b = this.root().guestBaselines; return !b || !Object.prototype.hasOwnProperty.call(b, accountId) || b[accountId] !== guestHash(guest); } catch { return true; }
  }
  /** Removes the guest save of this device. Identities stay as an empty list, so the legacy migration never runs again. */
  private dropGuestSave(original?: Record<string, string>): void {
    const kv = this.d.kv;
    const ids = decodeProfiles(kv.get(KEYS.identities), null, this.d.genId).profiles.map(p => p.id);
    kv.set(KEYS.identities, '[]'); kv.remove(KEYS.activeProfile);
    const keys = new Set([...Object.keys(original ?? {}).filter(key => /^bv\.(stats|streak)\./.test(key)), ...(kv.keys?.() ?? []).filter(key => /^bv\.(stats|streak)\./.test(key)), ...ids.map(KEYS.stats), ...[...DIFF.keys()].map(KEYS.streak)]);
    for (const key of keys) kv.remove(key);
  }
  /**
   * Settles a stale result of another tab (`conflicts`) on this device: `other` replaces the save with the alternative,
   * `local` keeps the save. Either way the losing collection is gone. Refused when the save changed since `generation`.
   */
  async resolveTabConflict(id: string, keep: 'local' | 'other', generation: number): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r) || this.scope === null) return false;
      const e = r.accounts[this.scope]; const i = e.conflicts.findIndex(c => c.id === id);
      if (i < 0 || e.generation !== generation) return false;
      const [other] = e.conflicts.splice(i, 1);
      if (keep === 'other') {
        invalidate(e.preferences, e.collection, other.collection);
        e.collection = other.collection; e.dirty = !collectionsEqual(e.collection, e.base);
        const ids = liveProfileIds(e.collection); if (!ids.includes(e.activeId ?? '')) e.activeId = ids[0] ?? null;
        r.epoch++;
      }
      e.generation++; this.persist(r);
      if (keep === 'other') { this.pinnedEpoch = r.epoch; this.writable = false; }
      return true;
    }); } catch { return false; }
  }
  async adoptIncoming(collection: AccountCollection, revision: number, generation: number): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r) || this.scope === null) return false;
      const e = r.accounts[this.scope]; if (e.dirty || e.conflicts.length || e.generation !== generation || revision < e.revision) return false;
      const normalized = normalizeCollection(collection); if (!normalized) return false;
      invalidate(e.preferences, e.collection, normalized); e.collection = normalized; e.base = normalized; e.revision = revision; e.generation++;
      const ids = liveProfileIds(normalized);
      if (!ids.includes(e.activeId ?? '')) e.activeId = ids[0] ?? null;
      r.epoch++; this.persist(r); this.pinnedEpoch = r.epoch; this.writable = false; return true;
    }); } catch { return false; }
  }
  async acknowledgePush(collection: AccountCollection, revision: number, _generation: number): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r) || this.scope === null) return false;
      const e = r.accounts[this.scope]; if (revision < e.revision) return false;
      e.base = collection; e.revision = revision; e.dirty = !collectionsEqual(e.collection, collection); this.persist(r); return true;
    }); } catch { return false; }
  }
  private virtual(e: Pick<AccountEnvelope, 'collection' | 'preferences' | 'activeId'>): { repo: KvRepository; map: Record<string, string> } {
    const settings = decodeSettings(this.d.kv.get(KEYS.settings), defaultSettings()); settings.inputPreferences = e.preferences;
    const map = fromDocs(e.collection); map[KEYS.settings] = encodeSettings(settings); map[KEYS.activeProfile] = e.activeId ?? '';
    return { map, repo: new KvRepository({ get: k => map[k] ?? null, set: (k, v) => { map[k] = v; }, remove: k => { delete map[k]; } }, this.d.genId) };
  }
  private async read<T>(run: (repo: SaveRepository) => Promise<T>, fallback: T): Promise<T> {
    try { const r = this.root(); if (!this.matches(r)) return fallback; return await run(r.selection ? this.virtual(r.selection.local).repo : this.scope === null ? this.d.guest : this.virtual(r.accounts[this.scope]).repo); } catch { return fallback; }
  }
  /** A write acknowledges only the documents it changed, never unseen progress in the rest of the save. */
  private trackWrite(before: AccountCollection, after: AccountCollection, generation: number, current = after): void {
    const oldDocs = new Map(before.map(doc => [doc.key, JSON.stringify(doc.body)]));
    const nextDocs = new Map(after.map(doc => [doc.key, JSON.stringify(doc.body)]));
    const touched = new Set([...new Set([...oldDocs.keys(), ...nextDocs.keys()])].filter(key => oldDocs.get(key) !== nextDocs.get(key)));
    this.baseline = [...this.baseline.filter(doc => !touched.has(doc.key)), ...after.filter(doc => touched.has(doc.key))];
    if (collectionsEqual(normalizeCollection(this.baseline)!, current)) this.baselineGeneration = generation;
  }
  private async write(run: (repo: SaveRepository) => Promise<SaveResult>): Promise<SaveResult> {
    try {
      if (!this.writable || !this.matches(this.root())) return bad;
      if (this.root().selection) return await this.d.exclusive(async () => {
        const r = this.root(), selection = r.selection;
        if (!this.writable || !this.matches(r) || !selection || selection.local.generation !== this.baselineGeneration || !collectionsEqual(selection.local.collection, normalizeCollection(this.baseline)!)) return bad;
        const { repo, map } = this.virtual(selection.local), result = await run(repo); if (!result.ok) return result;
        const collection = normalizeCollection(toDocs(map, 0)); if (!collection) return bad;
        for (const doc of selection.local.collection) if (doc.body === null && !collection.some(next => next.key === doc.key)) collection.push(doc);
        selection.local.collection = normalizeCollection(collection)!;
        selection.local.preferences = decodeSettings(map[KEYS.settings], defaultSettings()).inputPreferences;
        selection.local.activeId = map[KEYS.activeProfile] || null; selection.local.generation++;
        if (selection.guest) selection.guest = Object.fromEntries(Object.entries(map).filter(([key]) => isGuestKey(key)));
        this.persist(r); this.baseline = clone(selection.local.collection); this.baselineGeneration = selection.local.generation; this.d.onWrite(); return result;
      });
      if (this.scope === null) {
        return await this.d.guest.withWriteLock(async writer => {
          const r = this.root(); if (!this.writable || !this.matches(r) || r.selection) return bad;
          const before = this.guestCapture(), projected = this.virtual(before);
          const projectedResult = await run(projected.repo); if (!projectedResult.ok) return projectedResult;
          const intended = normalizeCollection(toDocs(projected.map, 0)); if (!intended) return bad;
          // Reserve the generation before mutating guest keys: a failed account-root write applies no guest edit.
          r.guestGeneration = (r.guestGeneration ?? 0) + 1; this.persist(r);
          const result = await run(writer); if (!result.ok) return result;
          const after = this.guestCapture();
          this.trackWrite(before.collection, intended, r.guestGeneration, after.collection); return result;
        });
      }
      const result = await this.d.exclusive(async () => {
        const r = this.root(); if (!this.writable || !this.matches(r) || this.scope === null) return bad;
        const e = r.accounts[this.scope];
        const pending = e.conflicts.find(c => c.id === this.pendingId);
        const own = pending ? { ...e, collection: pending.collection } : e;
        const before = own.collection;
        const { repo, map } = this.virtual(own);
        const result = await run(repo); if (!result.ok) return result;
        const projected = toDocs(map, 0);
        // Whole-collection snapshots may carry old tombstones. A settings/input save must not drop them and invent a dirty version.
        for (const doc of own.collection) if (doc.body === null && !projected.some(next => next.key === doc.key)) projected.push(doc);
        const collection = normalizeCollection(projected); if (!collection) return bad;
        const oldDocs = new Map(own.collection.map(doc => [doc.key, JSON.stringify(doc.body)]));
        const baseline = new Map(this.baseline.map(doc => [doc.key, JSON.stringify(doc.body)]));
        const nextDocs = new Map(collection.map(doc => [doc.key, JSON.stringify(doc.body)]));
        const touched = [...new Set([...oldDocs.keys(), ...nextDocs.keys()])].filter(key => oldDocs.get(key) !== nextDocs.get(key));
        e.preferences = decodeSettings(map[KEYS.settings], defaultSettings()).inputPreferences;
        e.activeId = map[KEYS.activeProfile] || null;
        // A stale match result is a durable alternative, never a silent overwrite or a failed-save toast.
        if (pending || touched.some(key => oldDocs.get(key) !== baseline.get(key))) {
          const touchedKeys = new Set(touched);
          const attempted = pending ? collection : normalizeCollection([...this.baseline.filter(doc => !touchedKeys.has(doc.key)), ...collection.filter(doc => touchedKeys.has(doc.key))])!;
          const id = pending?.id ?? `${this.d.genId()}-${e.generation}`;
          if (pending) pending.collection = attempted;
          else e.conflicts.push({ id, collection: attempted });
          e.generation++; this.persist(r); this.pendingId = id; this.baseline = clone(attempted);
          return result;
        }
        if (!collectionsEqual(collection, e.collection)) { e.collection = collection; e.generation++; e.dirty = !collectionsEqual(collection, e.base); }
        this.persist(r);
        this.trackWrite(before, collection, e.generation);
        return result;
      });
      if (result.ok) this.d.onWrite(); return result;
    } catch { return bad; }
  }
  async initializeInputs(c: InputCapabilities): Promise<SaveResult> {
    this.caps = c;
    let result: SaveResult;
    try { const selection = this.root().selection; result = selection ? (selection.local.preferences.version === 2 ? { ok: true } : bad) : await this.write(r => r.initializeInputs(c)); }
    catch { result = bad; }
    this.inputMigrationFailed = !result.ok; return result;
  }
  setInputSelection(id: string | null, s: InputSelection): Promise<SaveResult> { return this.write(r => r.setInputSelection(id, s)); }
  deleteInputSelection(id: string): Promise<SaveResult> { return this.write(r => r.deleteInputSelection(id)); }
  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.read(r => r.loadSettings(defaults), null); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.d.guest.loadTourPlayers(); }
  async saveSettings(s: Settings, tour: TourPlayerSeed[]): Promise<SaveResult> {
    try {
      if (!this.writable || !this.matches(this.root())) return bad;
      // Settings stay device-wide; the guest's map must never be replaced with another account's choices.
      const guest = await this.d.guest.loadSettings();
      return await this.d.guest.saveSettings({ ...s, inputPreferences: guest?.inputPreferences ?? freshPreferences() }, tour);
    } catch { return bad; }
  }
  async loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    // Capture the read's generation before yielding; a competing write during the read must not
    // advance our baseline to data this tab has not loaded.
    try { const r = this.root(), local = r.selection?.local ?? (this.scope === null ? this.guestCapture() : r.accounts[this.scope]); this.baseline = clone(local.collection); this.baselineGeneration = local.generation; } catch { /* reads stay empty on corrupt state */ }
    const loaded = await this.read(r => r.loadProfiles(), { profiles: [], activeId: null });
    this.profilesBefore = new Map(loaded.profiles.map(p => [p.id, JSON.stringify(projectProfile(p))])); return loaded;
  }
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    const before = this.profilesBefore, mine = new Map(profiles.map(p => [p.id, JSON.stringify(projectProfile(p))]));
    return this.write(async r => {
      if (this.scope === null || before.size === 0) return r.saveProfiles(profiles, activeId);
      const stored = (await r.loadProfiles()).profiles;
      const merged = stored.filter(p => !(before.has(p.id) && !mine.has(p.id)));
      for (const p of profiles) if (before.get(p.id) !== mine.get(p.id)) { const i = merged.findIndex(q => q.id === p.id); if (i < 0) merged.push(p); else merged[i] = p; }
      return r.saveProfiles(merged, activeId);
    });
  }
  loadStats(id: string): Promise<ProfileStats> { return this.read(r => r.loadStats(id), { ...newStatsFallback() }); }
  saveStats(id: string, s: ProfileStats): Promise<SaveResult> { return this.write(r => r.saveStats(id, s)); }
  deleteStats(id: string): Promise<SaveResult> { return this.write(r => r.deleteStats(id)); }
  loadStreak(level: number): Promise<Streak> { return this.read(r => r.loadStreak(level), { cur: 0, best: 0 }); }
  saveStreak(level: number, s: Streak): Promise<SaveResult> { return this.write(r => r.saveStreak(level, s)); }
}
