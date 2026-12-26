import { inputKey, normalizeInputs, type InputCapabilities, type InputSelection } from '../profile/input-selection';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';
import { KEYS } from './keys';
import type { KeyValueStore } from './kv-repository';
import type { LockableSaveRepository, SaveRepository, SaveResult } from './repository';

export interface ChoiceEnv {
  kv: KeyValueStore;
  /** The account the page plays in; null for the guest. */
  scope(): string | null;
  /** Differs between two pages, so a page never takes another page's record for its own. */
  pageId: string;
}

/** The profile `id` was picked, or the input `inputs` for it (null: a guest without a profile). `by` makes every record unique. */
interface Choice { scope: string | null; id: string | null; inputs?: InputSelection; by: string }

/**
 * Keeps a profile switch and an input choice whose write still waits for the storage lock when the page goes away (#2920).
 *
 * The choice is recorded at once, without the lock: one `localStorage` key per choice, written whole and never merged. A
 * newer choice, in any tab, replaces the record. A save that lands removes the record it saw when it was requested, so the
 * record of a later choice stays. What the next start finds is therefore a choice that no later write has superseded, and
 * it applies that through the normal, locked write path. The saves themselves are never written without the lock.
 */
export class ChoiceJournal implements SaveRepository {
  /** The active profile this page last loaded or saved: a save with another one is a switch. */
  private active: string | null | undefined;
  private count = 0;

  constructor(private readonly inner: SaveRepository & Partial<Pick<LockableSaveRepository, 'withWriteLock'>>, private readonly env: ChoiceEnv) {}

  /** The first storage step of a start, before anything is loaded: also applies the choices the last page could not write. */
  async initializeInputs(caps: InputCapabilities): Promise<SaveResult> {
    const result = await this.inner.initializeInputs(caps);
    if (result.ok) await this.applyRecords();
    return result;
  }
  setInputSelection(id: string | null, selection: InputSelection): Promise<SaveResult> {
    const key = KEYS.choiceInput(inputKey(id));
    this.record(key, { id, inputs: selection });
    return this.landing(key, () => this.inner.setInputSelection(id, selection));
  }
  deleteInputSelection(id: string): Promise<SaveResult> {
    return this.landing(KEYS.choiceInput(inputKey(id)), () => this.inner.deleteInputSelection(id));
  }
  async loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    const loaded = await this.inner.loadProfiles();
    this.active = loaded.activeId;
    return loaded;
  }
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    // Deleting the active profile activates another one too, but that is no choice: without the deletion it must not stay.
    const deleted = !!this.active && !profiles.some(p => p.id === this.active);
    if (activeId !== this.active && !deleted) this.record(KEYS.choiceActive, { id: activeId });
    this.active = activeId;
    return this.landing(KEYS.choiceActive, () => this.inner.saveProfiles(profiles, activeId));
  }

  loadSettings(defaults?: Settings): Promise<Settings | null> { return this.inner.loadSettings(defaults); }
  loadTourPlayers(): Promise<TourPlayerSeed[] | null> { return this.inner.loadTourPlayers(); }
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> { return this.inner.saveSettings(s, tourPlayers); }
  loadStats(profileId: string): Promise<ProfileStats> { return this.inner.loadStats(profileId); }
  saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> { return this.inner.saveStats(profileId, s); }
  deleteStats(profileId: string): Promise<SaveResult> { return this.inner.deleteStats(profileId); }
  loadStreak(level: number): Promise<Streak> { return this.inner.loadStreak(level); }
  saveStreak(level: number, s: Streak): Promise<SaveResult> { return this.inner.saveStreak(level, s); }

  private record(key: string, choice: Pick<Choice, 'id' | 'inputs'>): void {
    const full: Choice = { scope: this.env.scope(), ...choice, by: `${this.env.pageId}:${++this.count}` };
    try { this.env.kv.set(key, JSON.stringify(full)); } catch { /* storage full or blocked: the save itself reports it */ }
  }
  /** Runs a save that covers the record under `key` as it is now. A failed save keeps the record for the next start. */
  private async landing(key: string, save: () => Promise<SaveResult>): Promise<SaveResult> {
    const covered = this.read(key), result = await save();
    if (result.ok) this.remove(key, covered);
    return result;
  }
  private read(key: string): string | null { try { return this.env.kv.get(key); } catch { return null; } }
  private remove(key: string, raw: string | null): void {
    if (raw !== null && this.read(key) === raw) try { this.env.kv.remove(key); } catch { /* the next start removes it */ }
  }

  private async applyRecords(): Promise<void> {
    let keys: string[] = [];
    try { keys = (this.env.kv.keys?.() ?? []).filter(k => k.startsWith(KEYS.choicePrefix)); } catch { /* unreadable: nothing to apply */ }
    if (keys.length === 0) return;
    // `AccountRepository` has no such lock: its saves put only the changed profiles onto the stored list.
    if (this.inner.withWriteLock) await this.inner.withWriteLock(writer => this.apply(keys, writer));
    else await this.apply(keys, this.inner);
  }
  private async apply(keys: string[], repo: SaveRepository): Promise<void> {
    const { profiles, activeId } = await repo.loadProfiles();
    for (const key of keys.sort()) {   // the switch first: its list is the one just loaded
      // Read again right before the save: a choice another tab makes after this waits for the lock behind it and wins.
      const raw = this.read(key), choice = parse(raw);
      const known = choice?.scope === this.env.scope() && (choice.id === null || profiles.some(p => p.id === choice.id));
      if (choice && known && choice.inputs) await this.landing(key, () => repo.setInputSelection(choice.id, choice.inputs!));
      else if (choice && known && choice.id !== null && choice.id !== activeId) await this.landing(key, () => repo.saveProfiles(profiles, choice.id));
      else this.remove(key, raw);   // of another account, of a deleted profile, already stored or damaged
    }
  }
}

function parse(raw: string | null): Choice | null {
  try {
    const c = JSON.parse(raw ?? 'null') as Partial<Choice> | null;
    if (!c || (c.scope !== null && typeof c.scope !== 'string') || (c.id !== null && typeof c.id !== 'string')) return null;
    if (c.inputs !== undefined && !normalizeInputs(c.inputs)) return null;
    return c as Choice;
  } catch { return null; }
}
