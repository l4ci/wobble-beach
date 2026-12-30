import { newProfileStats as newStatsFallback } from '../profile/model';
import { KvRepository, type KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import type { TabSafeRepository } from './tab-safe-repository';
import { normalizeCollection } from './account-protocol';
import { PROTECTED_PROFILE_FIELDS, type AccountCollection } from '@wobble/shared/protocol';
import { decodeInputPreferences, forgetDeletedProfile, reduceInputPreferences, type InputCapabilities, type InputPreferences, type InputSelection } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import { carryOutfits, fromDocs, outfitsClash, toDocs, projectProfile } from './sync-docs';
import { rebase } from './sync-core';
import { KEYS } from './keys';
import { parseDocKey, parseLocalKey } from './doc-keys';
import { decodeProfiles } from './profile-codec';
import { DIFF } from '../config/difficulty';
import { FREE_ITEMS } from '../data/items';
import { ACCOUNT_STORE_KEY, type AccountActivation, type AccountEnvelope, type AccountPosition, type AccountRoot, type AccountWriteCommit, type LocalCapture, type PendingSelection } from './account-root';
import { clone, collectionsEqual, guestHash, isGuestKey } from './account-data';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

export type SaveResolution = 'equal' | 'adopt-local' | 'adopt-account' | 'conflict';
const hasData = (c: AccountCollection): boolean => c.some(doc => doc.body !== null);
/** A value a fresh profile holds too: 0, false, absent, or a list or record of such values. */
const blank = (v: unknown): boolean => v === undefined || v === null || v === 0 || v === false || (typeof v === 'object' && Object.values(v).every(blank));
/** Stats fields onboarding already writes without play: the invite token and the activated quest state. */
const SETUP_STATS: ReadonlySet<string> = new Set(['inviteToken', 'quests']);
/** Progress (#2030): games, economy, claims, streaks or an item beyond the free ones. Name, colour and look are not progress; an unknown document is. */
function hasProgress(c: AccountCollection): boolean {
  return c.some(({ key, body }) => {
    if (body === null) return false;
    const kind = parseDocKey(key)?.kind;
    if (kind === 'profile') { const inv: unknown = (body as { inventory?: unknown }).inventory; return !Array.isArray(inv) || inv.some(id => !FREE_ITEMS.includes(id as string)); }
    if (kind === 'stats') return typeof body !== 'object' || Object.entries(body).some(([k, v]) => !SETUP_STATS.has(k) && !blank(v) && !(k === 'rewardLevel' && v === 1));
    if (kind === 'streak') return !blank(body);
    return true;
  });
}
/**
 * How a device save and the account save meet. `dirty`: the device save holds changes the account never saw
 * (always true for a save that is not yet linked to this account). Equal saves acknowledge, an empty side takes
 * the other, a device without changes takes the account, a side without progress (#2030) yields to the other (the
 * device wins when neither has any); only two saves with progress and changes need the player.
 */
export function resolveSaves(local: AccountCollection, account: AccountCollection | null, dirty: boolean): SaveResolution {
  if (account === null) return 'adopt-local';
  if (collectionsEqual(local, account)) return 'equal';
  if (!hasData(account)) return 'adopt-local';
  if (!hasData(local)) return 'adopt-account';
  if (!dirty) return 'adopt-account';
  if (!hasProgress(account)) return 'adopt-local';
  if (!hasProgress(local)) return 'adopt-account';
  return 'conflict';
}
const bad: SaveResult = { ok: false, reason: 'local' };
/** Each document's body as JSON, by key. */
const bodies = (c: AccountCollection): Map<string, string> => new Map(c.map(doc => [doc.key, JSON.stringify(doc.body)]));
/** Each profile's synced content as JSON, by id. */
const profileBodies = (profiles: Profile[]): Map<string, string> => new Map(profiles.map(p => [p.id, JSON.stringify(projectProfile(p))]));
/** Keys whose body differs between two `bodies` maps; a document on one side only counts. */
const changedKeys = (was: Map<string, string>, now: Map<string, string>): string[] =>
  [...new Set([...was.keys(), ...now.keys()])].filter(key => was.get(key) !== now.get(key));
/** Whole-collection snapshots may carry old tombstones. A settings/input save must not drop them and invent a dirty version. */
function keepTombstones(next: AccountCollection, prev: AccountCollection): AccountCollection {
  for (const doc of prev) if (doc.body === null && !next.some(d => d.key === doc.key)) next.push(doc);
  return next;
}

interface Deps { guest: LockableSaveRepository & Partial<Pick<TabSafeRepository, 'noteSaved'>>; kv: KeyValueStore; exclusive<T>(fn: () => Promise<T>): Promise<T>; genId(): string; onWrite(): void }

/** Collection, revision/outbox, selected identity and its local input map share a single atomic commit. */
export class AccountRepository implements SaveRepository {
  private pinnedScope: string | null = null;
  private pinnedEpoch = -1;
  private writable = true;
  private inputMigrationFailed = false;
  /** Capabilities of this device, known once input migration ran; dormant accounts are reduced with them on activation. */
  private caps: InputCapabilities | null = null;
  /** The profiles as this tab last loaded or saved them, by id; null before the first of either. */
  private profilesBefore: Map<string, string> | null = null;
  private baseline: AccountCollection = [];
  private baselineGeneration = 0;
  private pendingId: string | null = null;
  constructor(private readonly d: Deps) {
    try {
      const r = readAccountRoot(d.kv); this.pinnedScope = r.scope; this.pinnedEpoch = r.epoch;
      const local = r.selection?.local ?? (r.scope === null ? this.guestCapture() : r.accounts[r.scope]!);
      this.baseline = clone(local.collection); this.baselineGeneration = local.generation;
    } catch { this.writable = false; }
  }
  /** Guest cloud guards run before an account or guest repository can safely be constructed. */
  static guestCloudHeld(kv: KeyValueStore): boolean { return guestCloudHeld(kv); }
  static position(kv: KeyValueStore): AccountPosition { return accountPosition(kv); }
  /** Judge the captured position only once the shared storage lock is held. */
  static async disableCloudAt(kv: KeyValueStore, at: AccountPosition, exclusive: Deps['exclusive']): Promise<boolean | null> {
    try { return await exclusive(async () => disableCloudAt(kv, at)); } catch { return false; }
  }
  cloudState(): ReturnType<typeof accountCloudState> { return accountCloudState(this.d.kv); }
  pendingSelection(): PendingSelection | undefined { return pendingAccountSelection(this.d.kv); }
  deviceToken(accountId: string): string | null { return accountDeviceToken(this.d.kv, accountId); }
  currentDeviceToken(): string | null { return currentAccountDeviceToken(this.d.kv); }
  hasDevice(accountId: string): boolean { return hasAccountDevice(this.d.kv, accountId); }
  position(): AccountPosition { return AccountRepository.position(this.d.kv); }
  guestCloudHeld(): boolean { return AccountRepository.guestCloudHeld(this.d.kv); }
  get scope(): string | null { return this.pinnedScope; }
  get epoch(): number { return this.pinnedEpoch; }
  private matches(r: AccountRoot): boolean { return r.scope === this.scope && r.epoch === this.epoch; }
  state(): AccountEnvelope | null { const r = readAccountRoot(this.d.kv); return this.scope === null ? null : clone(r.accounts[this.scope] ?? null); }
  /** Detached persisted snapshot for diagnostics; production consumers use the narrow live readers above. */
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
  /** The page plays the guest save itself: no account, no sign-in in another tab, no open choice between two saves. */
  playsGuest(): boolean { try { const r = this.root(); return this.scope === null && this.writable && this.matches(r) && !r.selection; } catch { return false; } }
  fenceWrites(): void { this.writable = false; }
  inputsReady(): boolean {
    try { return !this.inputMigrationFailed && (this.scope === null ? decodeSettings(this.d.kv.get(KEYS.settings), defaultSettings()).inputPreferences.version : this.state()?.preferences.version) === 2; } catch { return false; }
  }
  disableCloud(): Promise<boolean> { return this.d.exclusive(async () => markCloudDisabled(this.d.kv)); }
  /** `disableCloudAt` under the lock: null when the device left `at` before the lock was taken; false on a storage failure. */
  async disableCloudAt(at: AccountPosition): Promise<boolean | null> {
    return AccountRepository.disableCloudAt(this.d.kv, at, this.d.exclusive);
  }
  async hold(): Promise<void> { await this.d.exclusive(async () => { holdGuestCloud(this.d.kv); }); }
  private guestCapture(): LocalCapture { return captureGuestSave(this.d.kv, this.d.genId, this.epoch); }
  capture(): Promise<LocalCapture> {
    return this.d.exclusive(async () => {
      const r = this.root(); if (!this.matches(r)) throw new Error('scope changed');
      if (r.selection) return clone(r.selection.local);
      if (this.scope === null) return this.guestCapture();
      const e = r.accounts[this.scope]!;
      return clone({ collection: e.collection, preferences: e.preferences, activeId: e.activeId, scope: this.scope, epoch: this.epoch, generation: e.generation });
    });
  }
  /** Persist both candidates before any destructive request; a full disk prevents the request. */
  async stageSelection(accountId: string, local: LocalCapture, other: AccountCollection | null): Promise<'created' | 'joined' | false> {
    try { return await this.d.exclusive(async () => stageSelection(this.d.kv, this.at(), accountId, local, other, this.d.genId)); } catch { return false; }
  }
  /** Settle the interrupted pair before offering a third save that another device wrote meanwhile. */
  async advanceSelection(keep: 'local' | 'other', next: AccountCollection): Promise<boolean> {
    try { return await this.d.exclusive(async () => advanceSelection(this.d.kv, this.at(), keep, next)); } catch { return false; }
  }
  /** A stale server revision did not commit anything; only then may the staged candidates be discarded. */
  async cancelSelection(local: LocalCapture): Promise<void> {
    try { await this.d.exclusive(async () => { cancelSelection(this.d.kv, this.at(), local); }); } catch { /* Retain recovery data if cleanup fails. */ }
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
  /**
   * `live`: see `acknowledgePush`. The server's protected fields it takes over are no change of another tab: this tab's
   * baseline takes them too, so its next save of the same document is not parked as a stale result. `sent`: the pushed save.
   */
  async acknowledgePush(collection: AccountCollection, revision: number, _generation: number, live?: { sent: AccountCollection }, sent = live?.sent): Promise<boolean> {
    return this.transition(() => {
      const before = live ? this.state()?.collection ?? [] : null;
      if (!acknowledgePush(this.d.kv, this.at(), collection, revision, live, sent)) return false;
      const after = this.state();
      if (before && after && !collectionsEqual(before, after.collection)) this.followOwnChange(before, after.collection, after.generation);
      // The menu does not hold these slots yet, so the baseline stays: `unreadChanges` then asks for a reload.
      adoptOutfits(this.d.kv, this.at(), collection);
      return true;
    }, false);
  }
  /** Moves the baseline over documents that changed from `before` to `after` where it still held `before`. */
  private followOwnChange(before: AccountCollection, after: AccountCollection, generation: number): void {
    const was = bodies(before), now = new Map(after.map(doc => [doc.key, doc]));
    this.baseline = this.baseline.map(doc => {
      const next = now.get(doc.key);
      return next && was.get(doc.key) !== JSON.stringify(next.body) && was.get(doc.key) === JSON.stringify(doc.body) ? clone(next) : doc;
    });
    if (collectionsEqual(normalizeCollection(this.baseline)!, after)) this.baselineGeneration = generation;
  }
  private at(): AccountPosition { return { scope: this.scope, epoch: this.epoch }; }
  /** Runs a private scope transition under the lock; one that bumped the epoch fences this repository's writes. */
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
    try { const r = this.root(); if (!this.matches(r)) return fallback; return await run(r.selection ? this.virtual(r.selection.local).repo : this.scope === null ? this.d.guest : this.virtual(r.accounts[this.scope]!).repo); } catch { return fallback; }
  }
  /** A write acknowledges only the documents it changed, never unseen progress in the rest of the save. */
  private trackWrite(before: AccountCollection, after: AccountCollection, generation: number): void {
    const touched = new Set(changedKeys(bodies(before), bodies(after)));
    this.baseline = [...this.baseline.filter(doc => !touched.has(doc.key)), ...after.filter(doc => touched.has(doc.key))];
    if (collectionsEqual(normalizeCollection(this.baseline)!, after)) this.baselineGeneration = generation;
  }
  /** `committed` runs under the lock once an account write is stored, before the next queued write starts. */
  private async write(run: (repo: SaveRepository) => Promise<SaveResult>, committed: () => void = () => {}): Promise<SaveResult> {
    try {
      if (!this.writable || !this.matches(this.root())) return bad;
      if (this.root().selection) return await this.d.exclusive(async () => {
        const r = this.root(), selection = r.selection;
        if (!this.writable || !this.matches(r) || !selection || selection.local.generation !== this.baselineGeneration || !collectionsEqual(selection.local.collection, normalizeCollection(this.baseline)!)) return bad;
        const { repo, map } = this.virtual(selection.local), result = await run(repo); if (!result.ok) return result;
        const local = commitSelectionWrite(this.d.kv, r, map); if (!local) return bad;
        this.baseline = clone(local.collection); this.baselineGeneration = local.generation; committed(); this.d.onWrite();
        // The guest keys get this copy back when the choice is dropped: this tab has seen it already.
        if (this.scope === null && r.selection?.guest) this.d.guest.noteSaved?.(r.selection.guest);
        return result;
      });
      if (this.scope === null) {
        return await this.d.guest.withWriteLock(async writer => {
          const r = this.root(); if (!this.writable || !this.matches(r) || r.selection) return bad;
          const before = this.guestCapture(), projected = this.virtual(before);
          const projectedResult = await run(projected.repo); if (!projectedResult.ok) return projectedResult;
          if (!normalizeCollection(toDocs(projected.map, 0))) return bad;
          // Reserve the generation before mutating guest keys: a failed account-root write applies no guest edit.
          const generation = reserveGuestGeneration(this.d.kv, r);
          const result = await run(writer); if (!result.ok) return result;
          // What was stored, not what was asked for: the write first took in what another tab had saved (`TabSafeRepository`).
          const after = this.guestCapture();
          this.trackWrite(before.collection, after.collection, generation); return result;
        });
      }
      const result = await this.d.exclusive(async () => {
        const r = this.root(); if (!this.writable || !this.matches(r) || this.scope === null) return bad;
        const e = r.accounts[this.scope]!;
        const pending = e.conflicts.find(c => c.id === this.pendingId);
        const own = pending ? { ...e, collection: pending.collection } : e;
        const { repo, map } = this.virtual(own);
        const result = await run(repo); if (!result.ok) return result;
        const commit = commitAccountWrite(this.d.kv, r, this.scope, this.pendingId, map, this.baseline, this.d.genId); if (!commit) return bad;
        committed();
        if (commit.conflict) { this.pendingId = commit.id; this.baseline = clone(commit.attempted); return result; }
        this.trackWrite(commit.before, commit.collection, commit.generation);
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
    try { const r = this.root(), local = r.selection?.local ?? (this.scope === null ? this.guestCapture() : r.accounts[this.scope]!); this.baseline = clone(local.collection); this.baselineGeneration = local.generation; } catch { /* reads stay empty on corrupt state */ }
    const loaded = await this.read(r => r.loadProfiles(), { profiles: [], activeId: null });
    this.profilesBefore = profileBodies(loaded.profiles); return loaded;
  }
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    let mine: Map<string, string> | null = null;
    return this.write(async r => {
      if (this.scope === null) return r.saveProfiles(profiles, activeId);
      const stored = (await r.loadProfiles()).profiles, before = this.profilesBefore;
      // Compared under the lock: an earlier save may still have been queued when this one was called.
      mine = profileBodies(profiles);
      return r.saveProfiles(before ? rebase(stored, profiles, before, mine) : profiles, activeId);
    }, () => { if (mine) this.profilesBefore = mine; }); // what the caller has seen, not what is stored
  }
  loadStats(id: string): Promise<ProfileStats> { return this.read(r => r.loadStats(id), { ...newStatsFallback() }); }
  saveStats(id: string, s: ProfileStats): Promise<SaveResult> { return this.write(r => r.saveStats(id, s)); }
  deleteStats(id: string): Promise<SaveResult> { return this.write(r => r.deleteStats(id)); }
  loadStreak(level: number): Promise<Streak> { return this.read(r => r.loadStreak(level), { cur: 0, best: 0 }); }
  saveStreak(level: number, s: Streak): Promise<SaveResult> { return this.write(r => r.saveStreak(level, s)); }
}

/** Private persisted-state operations. Callers above own locking, scope and hydration fencing. */
const emptyRoot = (): AccountRoot => ({ version: 1, scope: null, epoch: 0, holdGuest: false, guestLinked: false, disabled: false, accounts: {} });
const persistRoot = (kv: KeyValueStore, r: AccountRoot): void => kv.set(ACCOUNT_STORE_KEY, JSON.stringify(r));

/** Invalid persisted ownership never becomes a fresh guest namespace. */
function readAccountRoot(kv: KeyValueStore): AccountRoot {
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
function accountCloudState(kv: KeyValueStore): Pick<AccountRoot, 'scope' | 'epoch' | 'disabled' | 'holdGuest' | 'guestLinked'> & { signedOut: boolean } {
  const { scope, epoch, disabled, holdGuest, guestLinked, signedOut } = readAccountRoot(kv);
  return { scope, epoch, disabled, holdGuest, guestLinked, signedOut: !!signedOut };
}
/** The staged recovery pair, if any. Reading never consumes or changes it. */
function pendingAccountSelection(kv: KeyValueStore): PendingSelection | undefined { return readAccountRoot(kv).selection; }
/** The bearer offered for identity discovery; disabled cloud state must never supply one. */
function currentAccountDeviceToken(kv: KeyValueStore): string | null {
  const root = readAccountRoot(kv); if (root.disabled) return null;
  return (root.scope === null ? null : root.accounts[root.scope]?.deviceToken) ?? kv.get(KEYS.syncToken);
}
/** Reuse this account's binding before considering a guest device that has never linked. */
function accountDeviceToken(kv: KeyValueStore, accountId: string): string | null {
  const root = readAccountRoot(kv);
  return Object.prototype.hasOwnProperty.call(root.accounts, accountId) ? root.accounts[accountId]!.deviceToken : root.accountDevices?.[accountId] ?? (root.guestLinked ? null : kv.get(KEYS.syncToken));
}
function hasAccountDevice(kv: KeyValueStore, accountId: string): boolean {
  return Object.prototype.hasOwnProperty.call(readAccountRoot(kv).accountDevices ?? {}, accountId);
}
function guestCloudHeld(kv: KeyValueStore): boolean {
  try { const r = readAccountRoot(kv); return r.disabled || r.holdGuest || r.guestLinked || r.scope !== null; } catch { return true; }
}
/** Caller holds the shared storage lock. A failed write must prevent a deletion request. */
function markCloudDisabled(kv: KeyValueStore): boolean {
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
      r.disabled = true; r.holdGuest = true; delete r.selection; persistRoot(kv, r);
    }
    return true;
  } catch { return false; }
}

/** The scope and epoch a request leaves with; see `disableCloudAt`. */
function accountPosition(kv: KeyValueStore): AccountPosition { const { scope, epoch } = readAccountRoot(kv); return { scope, epoch }; }
/**
 * Disables the cloud after a deletion answer, but only while the device is still where the request started: another tab
 * may have signed out or switched account meanwhile, and that scope was not deleted. Null means the device moved on and
 * nothing was written; otherwise the result of `markCloudDisabled`. Caller holds the shared storage lock.
 */
function disableCloudAt(kv: KeyValueStore, at: AccountPosition): boolean | null {
  const current = accountPosition(kv);
  return current.scope === at.scope && current.epoch === at.epoch ? markCloudDisabled(kv) : null;
}
/** Stops the guest save from syncing for good on this device. Throws when the stored state is unreadable. Caller holds the shared storage lock. */
function holdGuestCloud(kv: KeyValueStore): void {
  const r = readAccountRoot(kv);
  if (!r.holdGuest) { r.holdGuest = true; persistRoot(kv, r); }
}

/** Ids of the live (not deleted) profile documents, in collection order. */
function liveProfileIds(collection: AccountCollection): string[] {
  return collection.flatMap(d => { const k = parseDocKey(d.key); return k?.kind === 'profile' && d.body !== null ? [k.id] : []; });
}
/** Marks the profiles that `after` dropped as deleted in the input preferences and forgets their choices. */
function invalidate(preferences: InputPreferences, before: AccountCollection, after: AccountCollection): void {
  const current = new Set(liveProfileIds(after));
  for (const id of liveProfileIds(before)) if (!current.has(id)) forgetDeletedProfile(preferences, id);
}

/**
 * Applies `change` to the envelope of the account scope `at` and persists the root. Refuses (false, nothing written)
 * when the device left that scope or epoch meanwhile, or when `change` returns false. Caller holds the shared storage lock.
 */
function changeScope(kv: KeyValueStore, at: AccountPosition, change: (r: AccountRoot, e: AccountEnvelope) => boolean): boolean {
  const r = readAccountRoot(kv);
  if (at.scope === null || r.scope !== at.scope || r.epoch !== at.epoch) return false;
  const e = r.accounts[at.scope]; if (!e || !change(r, e)) return false;
  persistRoot(kv, r); return true;
}
const firstLive = (e: AccountEnvelope): void => { const ids = liveProfileIds(e.collection); if (!ids.includes(e.activeId ?? '')) e.activeId = ids[0] ?? null; };
const STATS_PROTECTED = PROTECTED_PROFILE_FIELDS.filter(k => k !== 'inventory');
/**
 * `local` with the protected fields (`PROTECTED_PROFILE_FIELDS`) of `reply` in every `profile:`/`stats:` document that is
 * still as it was `sent`: `inventory` of the profile, the rest of the stats, a field absent in the reply absent here too. A
 * document changed since the push keeps its own values and goes out with the next push.
 */
function adoptProtected(local: AccountCollection, sent: AccountCollection, reply: AccountCollection): AccountCollection {
  const was = bodies(sent), server = new Map(reply.map(d => [d.key, d.body]));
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
function acknowledgePush(kv: KeyValueStore, at: AccountPosition, collection: AccountCollection, revision: number, live?: { sent: AccountCollection }, sent?: AccountCollection): boolean {
  return changeScope(kv, at, (_r, e) => {
    if (revision < e.revision) return false;
    if (live) {
      const adopted = adoptProtected(e.collection, live.sent, collection);
      if (!collectionsEqual(adopted, e.collection)) { e.collection = adopted; e.generation++; }
    }
    // A set saved during the push into a slot this device did not know (#2687): the base stays without it, so the next pass asks.
    // A slot the push itself filled is known, and the player may replace it at once.
    const known = sent ?? e.base;
    e.base = outfitsClash(known, e.collection, collection) ? withOutfitsOf(collection, known) : collection;
    e.revision = revision; e.dirty = !collectionsEqual(e.collection, e.base); return true;
  });
}
/** `docs` with the outfit slots of `from`, a profile without any there included. */
function withOutfitsOf(docs: AccountCollection, from: AccountCollection): AccountCollection {
  const slots = new Map(from.map(d => [d.key, (d.body as { outfits?: unknown } | null)?.outfits]));
  return normalizeCollection(docs.map(d => parseDocKey(d.key)?.kind === 'profile' && d.body ? { ...d, body: { ...d.body, outfits: slots.get(d.key) } } : d)) ?? docs;
}
/**
 * Outfit slots (#2687) the server kept for a push that did not know them: a save last loaded by a version before the slots
 * lacks them. Without this the outbox would never get clean.
 */
function adoptOutfits(kv: KeyValueStore, at: AccountPosition, reply: AccountCollection): boolean {
  return changeScope(kv, at, (_r, e) => {
    const adopted = normalizeCollection(carryOutfits(e.collection, reply));
    if (!adopted || collectionsEqual(adopted, e.collection)) return false;
    e.collection = adopted; e.generation++; e.dirty = !collectionsEqual(adopted, e.base); return true;
  });
}
/** Replaces a clean save with a newer account save from another device; the epoch moves so readers reload. */
function adoptIncoming(kv: KeyValueStore, at: AccountPosition, collection: AccountCollection, revision: number, generation: number): boolean {
  return changeScope(kv, at, (r, e) => {
    if (e.dirty || e.conflicts.length || e.generation !== generation || revision < e.revision) return false;
    const normalized = normalizeCollection(collection); if (!normalized) return false;
    invalidate(e.preferences, e.collection, normalized); e.collection = normalized; e.base = normalized; e.revision = revision; e.generation++;
    firstLive(e); r.epoch++; return true;
  });
}
/** Settles a stale result of another tab: `other` replaces the save, `local` keeps it; the losing collection is gone either way. */
function resolveTabConflict(kv: KeyValueStore, at: AccountPosition, id: string, keep: 'local' | 'other', generation: number): boolean {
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

const freshPreferences = (): InputPreferences => ({ version: 2, choices: {}, recovery: {}, deleted: [] });
/** Local keys of the guest's synced documents: every stored one plus each profile's stats and each level's streak. */
function guestDocKeys(kv: KeyValueStore, ids: readonly string[]): Set<string> {
  const keys = [...(kv.keys?.() ?? []), ...ids.map(KEYS.stats), ...[...DIFF.keys()].map(KEYS.streak)];
  return new Set(keys.filter(key => parseLocalKey(key) !== null));
}
function guestSaveKeys(kv: KeyValueStore, genId: () => string): Record<string, string> {
  const raw: Record<string, string> = {};
  const identities = kv.get(KEYS.identities); if (identities !== null) raw[KEYS.identities] = identities;
  const ids = decodeProfiles(identities, null, genId).profiles.map(p => p.id);
  for (const key of guestDocKeys(kv, ids)) { const value = kv.get(key); if (value !== null) raw[key] = value; }
  const active = kv.get(KEYS.activeProfile); if (active !== null) raw[KEYS.activeProfile] = active;
  return raw;
}
function captureGuestSave(kv: KeyValueStore, genId: () => string, epoch: number): LocalCapture {
  const raw = guestSaveKeys(kv, genId);
  return { collection: normalizeCollection(toDocs(raw, 0))!, preferences: decodeSettings(kv.get(KEYS.settings), defaultSettings()).inputPreferences,
    activeId: kv.get(KEYS.activeProfile) || null, scope: null, epoch, generation: readAccountRoot(kv).guestGeneration ?? 0 };
}

/** Activates a captured save atomically. Caller holds the shared storage lock; throws on storage failure. */
function activateAccount(kv: KeyValueStore, at: AccountPosition, a: AccountActivation, context: { genId(): string; caps: InputCapabilities | null; inputMigrationFailed: boolean }): AccountPosition | false {
  const r = readAccountRoot(kv); if (r.scope !== at.scope || r.epoch !== at.epoch || a.capture.scope !== at.scope || a.capture.epoch !== at.epoch || context.inputMigrationFailed) return false;
  if (r.disabled && (!a.reactivate || a.deviceToken === kv.get(KEYS.syncToken) || Object.values(r.accounts).some(e => e.deviceToken === a.deviceToken))) return false;
  const current = r.selection?.local ?? (at.scope === null ? captureGuestSave(kv, context.genId, at.epoch) : r.accounts[at.scope]!);
  if (current.preferences.version !== 2 || !collectionsEqual(current.collection, a.capture.collection) || (at.scope !== null && current.generation !== a.capture.generation)) return false;
  const collection = normalizeCollection(a.collection); if (!collection || !Number.isSafeInteger(a.revision) || a.revision < 1) return false;
  if (r.selection && r.selection.accountId !== a.accountId) return false;
  // Direct callers also stage before removing guest keys. The server path staged before select.
  if (a.dropGuest && a.capture.scope === null && !r.selection) {
    r.selection = { accountId: a.accountId, local: clone(a.capture), other: collection, guest: guestSaveKeys(kv, context.genId) }; persistRoot(kv, r);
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
  persistRoot(kv, r);
  return { scope: r.scope, epoch: r.epoch };
}

/** Forgets the active envelope and retains its device binding. Null means no change; false means refused.
 * Caller holds the shared storage lock. Fence repository writes before attempting storage, including on failure. */
function signOutAccount(kv: KeyValueStore, at: AccountPosition, context: { genId(): string; fenceWrites(): void }): AccountPosition | false | null {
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
  persistRoot(kv, r);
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
  for (const key of Object.keys(original ?? {})) if (parseLocalKey(key)) kv.remove(key);
  for (const key of guestDocKeys(kv, ids)) kv.remove(key);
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
  if (!unchanged()) persistRoot(kv, r); return result;
}
/** Persists both candidates (this device's save and the account's) before any destructive request; the same request joins, another is refused. */
function stageSelection(kv: KeyValueStore, at: AccountPosition, accountId: string, local: LocalCapture, other: AccountCollection | null, genId: () => string): 'created' | 'joined' | false {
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
function advanceSelection(kv: KeyValueStore, at: AccountPosition, keep: 'local' | 'other', next: AccountCollection): boolean {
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
function cancelSelection(kv: KeyValueStore, at: AccountPosition, local: LocalCapture): boolean {
  return changeRoot<boolean>(kv, at, r => {
    if (!r.selection || r.selection.shared || JSON.stringify(r.selection.local) !== JSON.stringify(local)) return false;
    delete r.selection; return true;
  });
}
/** Folds a save made through the repository into the staged local candidate while a recovery selection is pending. `r` is the root read before the write ran. */
function commitSelectionWrite(kv: KeyValueStore, r: AccountRoot, map: Record<string, string>): LocalCapture | false {
  const selection = r.selection; if (!selection) return false;
  const collection = normalizeCollection(toDocs(map, 0)); if (!collection) return false;
  selection.local.collection = normalizeCollection(keepTombstones(collection, selection.local.collection))!;
  selection.local.preferences = decodeSettings(map[KEYS.settings] ?? null, defaultSettings()).inputPreferences;
  selection.local.activeId = map[KEYS.activeProfile] || null; selection.local.generation++;
  if (selection.guest) selection.guest = Object.fromEntries(Object.entries(map).filter(([key]) => isGuestKey(key)));
  persistRoot(kv, r); return selection.local;
}
/** Reserves the next guest generation before guest keys change: a failed root write applies no guest edit. */
function reserveGuestGeneration(kv: KeyValueStore, r: AccountRoot): number {
  r.guestGeneration = (r.guestGeneration ?? 0) + 1; persistRoot(kv, r); return r.guestGeneration;
}
/** Folds a save made through the repository into the active account's envelope, or parks it as a durable alternative. `baseline` is what this tab last loaded. */
function commitAccountWrite(kv: KeyValueStore, r: AccountRoot, scope: string, pendingId: string | null, map: Record<string, string>, baseline: AccountCollection, genId: () => string): AccountWriteCommit | false {
  const e = r.accounts[scope]; if (!e) return false;
  const pending = e.conflicts.find(c => c.id === pendingId);
  const own = pending ? { ...e, collection: pending.collection } : e;
  const before = own.collection;
  const projected = toDocs(map, 0);
  const collection = normalizeCollection(keepTombstones(projected, own.collection)); if (!collection) return false;
  const oldDocs = bodies(own.collection), base = bodies(baseline);
  const touched = changedKeys(oldDocs, bodies(collection));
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
