import { newProfileStats as newStatsFallback } from '../profile/model';
import { KvRepository, type KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import { normalizeCollection } from './account-protocol';
import type { AccountCollection } from '@wobble/shared/protocol';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import { fromDocs, toDocs, projectProfile } from './sync-docs';
import { KEYS } from './keys';
import { ACCOUNT_STORE_KEY, activateAccount, signOutAccount, captureGuestSave, guestSaveKeys, guestHash, freshPreferences, type AccountActivation, acknowledgePush, adoptIncoming, clone, liveProfileIds, resolveTabConflict, collectionsEqual, holdGuestCloud, isGuestKey, markCloudDisabled, readAccountRoot, type AccountEnvelope, type AccountPosition, type AccountRoot, type LocalCapture } from './account-root';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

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
const bad: SaveResult = { ok: false, reason: 'local' };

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
  async hold(): Promise<void> { await this.d.exclusive(async () => { holdGuestCloud(this.d.kv); }); }
  private guestKeys(): Record<string, string> { return guestSaveKeys(this.d.kv, this.d.genId); }
  private guestCapture(): LocalCapture { return captureGuestSave(this.d.kv, this.d.genId, this.epoch); }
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
  async activate(a: AccountActivation): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const position = activateAccount(this.d.kv, this.at(), a, { genId: this.d.genId, caps: this.caps, inputMigrationFailed: this.inputMigrationFailed });
      if (!position) return false;
      this.pinnedScope = position.scope; this.pinnedEpoch = position.epoch; this.writable = false; this.pendingId = null;
      return true;
    }); } catch { return false; }
  }
  /** Forget gameplay data atomically, retaining only the device binding needed to fetch the account again. */
  async signOut(): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      const position = signOutAccount(this.d.kv, this.at(), { genId: this.d.genId, fenceWrites: () => this.fenceWrites() });
      if (position === false) return false;
      if (position) { this.pinnedScope = null; this.pinnedEpoch = position.epoch; this.pendingId = null; this.baseline = []; }
      return true;
    }); } catch { return false; }
  }
  /** True when the guest save differs from the one this device last linked to or signed out of `accountId` with; unknown counts as changed. */
  guestChangedSince(accountId: string, guest: AccountCollection): boolean {
    try { const b = this.root().guestBaselines; return !b || !Object.prototype.hasOwnProperty.call(b, accountId) || b[accountId] !== guestHash(guest); } catch { return true; }
  }
  /**
   * Settles a stale result of another tab (`conflicts`) on this device: `other` replaces the save with the alternative,
   * `local` keeps the save. Either way the losing collection is gone. Refused when the save changed since `generation`.
   */
  async resolveTabConflict(id: string, keep: 'local' | 'other', generation: number): Promise<boolean> {
    return this.transition(() => resolveTabConflict(this.d.kv, this.at(), id, keep, generation), keep === 'other');
  }
  async adoptIncoming(collection: AccountCollection, revision: number, generation: number): Promise<boolean> {
    return this.transition(() => adoptIncoming(this.d.kv, this.at(), collection, revision, generation), true);
  }
  async acknowledgePush(collection: AccountCollection, revision: number, _generation: number): Promise<boolean> {
    return this.transition(() => acknowledgePush(this.d.kv, this.at(), collection, revision), false);
  }
  private at(): AccountPosition { return { scope: this.scope, epoch: this.epoch }; }
  /** Runs a scope transition of `account-root` under the lock; one that bumped the epoch fences this repository's writes. */
  private async transition(run: () => boolean, movesEpoch: boolean): Promise<boolean> {
    try { return await this.d.exclusive(async () => {
      if (!run()) return false;
      if (movesEpoch) { this.pinnedEpoch = this.root().epoch; this.writable = false; }
      return true;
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
