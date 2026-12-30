import { KEYS } from './keys';
import { decodeProfiles, unsupportedProfileSchema } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import { decodeStreak } from './streak-codec';
import { keepHigher, mergeTabProfiles, mergeTabStats, mergeTabStreak, wroteOver } from './tab-merge';
import type { KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';
import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

/** The part of the guest save the running game holds in memory. */
export interface HeldGuestSave { profiles: Profile[]; stats: Record<string, ProfileStats>; streaks: Record<number, Streak> }

/**
 * The guest save of a browser with several open tabs. Every tab holds the whole save in memory and writes whole documents,
 * so a tab must never write one over a newer one it has not read.
 *
 * The rule: remember the stored text this tab last read or wrote. Before a write, under the storage lock, compare it with
 * the text there now. If another tab wrote meanwhile, first take its document in (`tab-merge.ts`), then write. The caller's
 * object is changed in place, so the tab goes on from the merged values. The comparison needs no clock and no message
 * between tabs: a tab that slept for a day is safe too. Without Web Locks the read, the merge and the write still run in
 * one task, so only two writes in the same instant could meet.
 *
 * A tab of a version before this rule can still write old statistics over newer ones. Their totals are then below the ones this
 * tab last saw: the higher values stay (`keepHigher`).
 *
 * Only the guest save goes through here; an account save has its own conflict rules (`AccountRepository`).
 */
export class TabSafeRepository implements LockableSaveRepository {
  /** Stored text by key, as this tab last read or wrote it; null: there was none, which counts as an empty document. */
  private readonly seen = new Map<string, string | null>();
  /** Statistics to measure this tab's own changes from, where the stored text cannot serve: an old version wrote it. */
  private readonly basis = new Map<string, ProfileStats>();
  /** Profiles another tab created, which this tab does not hold; and profiles another tab deleted, which it still holds. */
  private readonly foreign = new Set<string>();
  private readonly gone = new Set<string>();
  private readonly direct: SaveRepository;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly inner: LockableSaveRepository, private readonly kv: KeyValueStore) { this.direct = this.over(inner); }

  /** One write of this tab at a time, also without Web Locks: an overlapping one would take this tab's own write for another tab's. */
  withWriteLock<T>(run: (writer: SaveRepository) => Promise<T>): Promise<T> {
    const result = this.queue.then(() => this.inner.withWriteLock(writer => run(this.over(writer))));
    this.queue = result.catch(() => {});
    return result;
  }

  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.inner.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.inner.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.inner.saveSettings(s, tourPlayers); }
  initializeInputs(caps: InputCapabilities): Promise<SaveResult> { return this.inner.initializeInputs(caps); }
  setInputSelection(id: string | null, selection: InputSelection): Promise<SaveResult> { return this.inner.setInputSelection(id, selection); }
  deleteInputSelection(id: string): Promise<SaveResult> { return this.inner.deleteInputSelection(id); }
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> { return this.direct.loadProfiles(); }
  loadStats(id: string): Promise<ProfileStats> { return this.direct.loadStats(id); }
  loadStreak(level: number): Promise<Streak> { return this.direct.loadStreak(level); }
  deleteStats(id: string): Promise<SaveResult> { return this.inner.deleteStats(id); }
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> { return this.withWriteLock(w => w.saveProfiles(profiles, activeId)); }
  saveStats(id: string, s: ProfileStats): Promise<SaveResult> { return this.withWriteLock(w => w.saveStats(id, s)); }
  saveStreak(level: number, s: Streak): Promise<SaveResult> { return this.withWriteLock(w => w.saveStreak(level, s)); }

  /** Takes what other tabs saved into the save the game holds; writes nothing. Returns whether something changed. */
  takeIn(held: HeldGuestSave): boolean {
    try {
      let changed = this.changed(KEYS.identities) !== null;
      this.takeProfiles(held.profiles);
      for (const [id, st] of Object.entries(held.stats)) changed = this.takeStats(id, st) || changed;
      for (const [level, st] of Object.entries(held.streaks)) changed = this.takeStreak(Number(level), st) || changed;
      return changed;
    } catch { return false; }   // unreadable store: the next save tries again
  }

  /** The guest's documents were saved elsewhere on behalf of this tab (`AccountRepository`, while an account choice is open). */
  noteSaved(texts: Record<string, string>): void { for (const [key, text] of Object.entries(texts)) if (this.seen.has(key)) this.remember(key, text); }

  /** The guarded documents over `repo`; a writer when `repo` is one. */
  private over(repo: SaveRepository): SaveRepository {
    const saved = async (key: string, write: () => Promise<SaveResult>): Promise<SaveResult> => {
      const result = await write();
      if (result.ok) this.see(key);
      return result;
    };
    return {
      loadSettings: defaults => repo.loadSettings(defaults), loadTourPlayers: () => repo.loadTourPlayers(),
      saveSettings: (s, players) => repo.saveSettings(s, players), initializeInputs: caps => repo.initializeInputs(caps),
      setInputSelection: (id, selection) => repo.setInputSelection(id, selection), deleteInputSelection: id => repo.deleteInputSelection(id),
      deleteStats: id => repo.deleteStats(id),
      loadProfiles: async () => { const loaded = await repo.loadProfiles(); this.see(KEYS.identities); this.foreign.clear(); this.gone.clear(); return loaded; },
      // The text to compare with, also for a save whose migration is not written yet.
      loadStats: async id => { const st = await repo.loadStats(id), key = KEYS.stats(id); if (!this.see(key)) this.seen.set(key, encodeStats(st)); return st; },
      loadStreak: async level => { const st = await repo.loadStreak(level); this.see(KEYS.streak(level)); return st; },
      saveProfiles: async (profiles, activeId) => {
        const list = this.guard(() => this.takeProfiles(profiles)) ?? profiles;
        const active = activeId === null || list.some(p => p.id === activeId) ? activeId : list[0]?.id ?? null;
        return saved(KEYS.identities, () => repo.saveProfiles(list, active));
      },
      saveStats: async (id, s) => {
        if (this.guard(() => this.deletedElsewhere(id))) return { ok: true };
        this.guard(() => this.takeStats(id, s));
        return saved(KEYS.stats(id), () => repo.saveStats(id, s));
      },
      saveStreak: async (level, s) => {
        // The game saves a streak only when a match ended: 0 here is a loss, also when it was 0 before.
        this.guard(() => this.takeStreak(level, s, true));
        return saved(KEYS.streak(level), () => repo.saveStreak(level, s));
      },
    };
  }

  /** A store that cannot be read cannot be compared; the write that follows reports the failure. */
  private guard<T>(run: () => T): T | null { try { return run(); } catch { return null; } }
  /** Remembers the stored text; false when there is none. */
  private see(key: string): boolean {
    return this.guard(() => { const raw = this.kv.get(key); this.remember(key, raw); return raw !== null; }) ?? false;
  }
  private remember(key: string, text: string | null): void { this.seen.set(key, text); this.basis.delete(key); }
  /** The text of `key` before and now, when another tab changed it since this tab last looked; else null. */
  private changed(key: string): { was: string | null; now: string } | null {
    const now = this.kv.get(key), was = this.seen.get(key);
    return now === null || was === undefined || was === now ? null : { was, now };
  }

  private takeStats(id: string, mine: ProfileStats): boolean {
    const key = KEYS.stats(id), text = this.changed(key);
    if (!text || !isJson(text.now, v => typeof v === 'object' && v !== null && !Array.isArray(v))) return false;
    const base = this.basis.get(key) ?? decodeStats(text.was), stored = decodeStats(text.now), over = wroteOver(base, stored);
    replace(mine, over ? keepHigher(mine, stored) : mergeTabStats(base, mine, stored));
    this.remember(key, text.now);
    // Another new tab restores the same totals, so they are no gain when they come back.
    if (over) this.basis.set(key, keepHigher(base, stored));
    return true;
  }
  private takeStreak(level: number, mine: Streak, played = false): boolean {
    const key = KEYS.streak(level), text = this.changed(key);
    if (!text) return false;
    const read = (raw: string | null): Streak => { try { return decodeStreak(JSON.parse(raw ?? 'null')); } catch { return decodeStreak(null); } };
    replace(mine, mergeTabStreak(read(text.was), mine, read(text.now), played));
    this.seen.set(key, text.now); return true;
  }
  /**
   * The whole list to store, or null when this tab's own list is the whole list. The profiles this tab holds are changed in
   * place; it shows the ones created in another tab from its next start on.
   */
  private takeProfiles(mine: Profile[]): Profile[] | null {
    const now = this.kv.get(KEYS.identities), was = this.seen.get(KEYS.identities);
    if (now === null || was === undefined || (now === was && !this.foreign.size && !this.gone.size)) return null;
    if (unsupportedProfileSchema(now) || !isJson(now, Array.isArray)) return null;
    const read = (raw: string | null): Profile[] => { let n = 0; return decodeProfiles(raw, null, () => `unnamed-${++n}`).profiles; };
    const base = read(was).filter(p => !this.foreign.has(p.id)), stored = read(now);
    const has = (list: Profile[], id: string): boolean => list.some(p => p.id === id);
    for (const p of stored) if (!has(base, p.id) && !has(mine, p.id)) this.foreign.add(p.id);
    for (const p of base) if (!has(stored, p.id) && has(mine, p.id)) this.gone.add(p.id);
    const list = mergeTabProfiles(base, mine.filter(p => !this.gone.has(p.id)), stored);
    for (const p of mine) { const merged = list.find(l => l.id === p.id); if (merged) replace(p, merged); }
    this.seen.set(KEYS.identities, now);
    return list;
  }
  /** Another tab deleted this profile with its statistics: a late result must not bring the document back. */
  private deletedElsewhere(id: string): boolean {
    if (!this.seen.has(KEYS.stats(id)) || this.kv.get(KEYS.stats(id)) !== null) return false;
    const list = this.kv.get(KEYS.identities);
    return list !== null && isJson(list, v => Array.isArray(v) && !v.some((p: { id?: unknown } | null) => p?.id === id));
  }
}

function isJson(raw: string, valid: (v: unknown) => boolean): boolean { try { return valid(JSON.parse(raw)); } catch { return false; } }
/** Gives `target` exactly the fields of `next`, so every holder of the object sees them. */
function replace<T extends object>(target: T, next: T): void {
  for (const key of Object.keys(target)) if (!(key in next)) delete target[key as keyof T];
  Object.assign(target, next);
}
