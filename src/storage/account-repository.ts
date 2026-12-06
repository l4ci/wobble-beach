import { newProfileStats as newStatsFallback } from '../profile/model';
import { KvRepository, type KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import { normalizeCollection } from './account-protocol';
import type { AccountCollection } from '@wobble/shared/protocol';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import { decodeSettings, defaultSettings, encodeSettings } from './settings-codec';
import { fromDocs, toDocs, projectProfile } from './sync-docs';
import { KEYS } from './keys';
import { parseDocKey } from './doc-keys';
import { FREE_ITEMS } from '../data/items';
import { stageSelection, commitSelectionWrite, reserveGuestGeneration, commitAccountWrite, advanceSelection, cancelSelection, activateAccount, signOutAccount, captureGuestSave, guestHash, freshPreferences, type AccountActivation, acknowledgePush, adoptIncoming, clone, resolveTabConflict, collectionsEqual, holdGuestCloud, markCloudDisabled, disableCloudAt, readAccountRoot, type AccountEnvelope, type AccountPosition, type AccountRoot, type LocalCapture } from './account-root';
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
  inputsReady(): boolean {
    try { return !this.inputMigrationFailed && (this.scope === null ? decodeSettings(this.d.kv.get(KEYS.settings), defaultSettings()).inputPreferences.version : this.state()?.preferences.version) === 2; } catch { return false; }
  }
  disableCloud(): Promise<boolean> { return this.d.exclusive(async () => markCloudDisabled(this.d.kv)); }
  /** `disableCloudAt` under the lock: null when the device left `at` before the lock was taken; false on a storage failure. */
  async disableCloudAt(at: AccountPosition): Promise<boolean | null> {
    try { return await this.d.exclusive(async () => disableCloudAt(this.d.kv, at)); } catch { return false; }
  }
  async hold(): Promise<void> { await this.d.exclusive(async () => { holdGuestCloud(this.d.kv); }); }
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
   * baseline takes them too, so its next save of the same document is not parked as a stale result.
   */
  async acknowledgePush(collection: AccountCollection, revision: number, _generation: number, live?: { sent: AccountCollection }): Promise<boolean> {
    return this.transition(() => {
      const before = live ? this.state()?.collection ?? [] : null;
      if (!acknowledgePush(this.d.kv, this.at(), collection, revision, live)) return false;
      const after = this.state();
      if (before && after && !collectionsEqual(before, after.collection)) this.followOwnChange(before, after.collection, after.generation);
      return true;
    }, false);
  }
  /** Moves the baseline over documents that changed from `before` to `after` where it still held `before`. */
  private followOwnChange(before: AccountCollection, after: AccountCollection, generation: number): void {
    const was = new Map(before.map(doc => [doc.key, JSON.stringify(doc.body)])), now = new Map(after.map(doc => [doc.key, doc]));
    this.baseline = this.baseline.map(doc => {
      const next = now.get(doc.key);
      return next && was.get(doc.key) !== JSON.stringify(next.body) && was.get(doc.key) === JSON.stringify(doc.body) ? clone(next) : doc;
    });
    if (collectionsEqual(normalizeCollection(this.baseline)!, after)) this.baselineGeneration = generation;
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
        const local = commitSelectionWrite(this.d.kv, r, map); if (!local) return bad;
        this.baseline = clone(local.collection); this.baselineGeneration = local.generation; this.d.onWrite(); return result;
      });
      if (this.scope === null) {
        return await this.d.guest.withWriteLock(async writer => {
          const r = this.root(); if (!this.writable || !this.matches(r) || r.selection) return bad;
          const before = this.guestCapture(), projected = this.virtual(before);
          const projectedResult = await run(projected.repo); if (!projectedResult.ok) return projectedResult;
          const intended = normalizeCollection(toDocs(projected.map, 0)); if (!intended) return bad;
          // Reserve the generation before mutating guest keys: a failed account-root write applies no guest edit.
          const generation = reserveGuestGeneration(this.d.kv, r);
          const result = await run(writer); if (!result.ok) return result;
          const after = this.guestCapture();
          this.trackWrite(before.collection, intended, generation, after.collection); return result;
        });
      }
      const result = await this.d.exclusive(async () => {
        const r = this.root(); if (!this.writable || !this.matches(r) || this.scope === null) return bad;
        const e = r.accounts[this.scope];
        const pending = e.conflicts.find(c => c.id === this.pendingId);
        const own = pending ? { ...e, collection: pending.collection } : e;
        const { repo, map } = this.virtual(own);
        const result = await run(repo); if (!result.ok) return result;
        const commit = commitAccountWrite(this.d.kv, r, this.scope, this.pendingId, map, this.baseline, this.d.genId); if (!commit) return bad;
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
