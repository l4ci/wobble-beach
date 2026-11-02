import type { InputCapabilities, InputSelection } from '../profile/input-selection';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

/** `local`: the device store rejected the write; `sync`: reserved for the cloud layer. */
export type SaveResult = { ok: true } | { ok: false; reason: 'local' | 'sync' };

export interface SaveRepository {
  initializeInputs?(capabilities: InputCapabilities): Promise<SaveResult>;
  setInputSelection?(id: string | null, selection: InputSelection): Promise<SaveResult>;
  deleteInputSelection?(id: string): Promise<SaveResult>;
  /** null = nothing stored. `defaults` supplies every field that is missing or invalid. */
  loadSettings(defaults?: Settings): Promise<Settings | null>;
  /** null = absent or not an array (caller keeps its current players). */
  loadTourPlayers(): Promise<TourPlayerSeed[] | null>;
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult>;
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }>;
  /** previousIds comes from a read under the caller's exclusive lock, avoiding a second fallible read during sync adoption. */
  saveProfiles(profiles: Profile[], activeId: string | null, previousIds?: readonly string[]): Promise<SaveResult>;
  /** Defaults when absent or corrupt. */
  loadStats(profileId: string): Promise<ProfileStats>;
  saveStats(profileId: string, s: ProfileStats): Promise<SaveResult>;
  deleteStats(profileId: string): Promise<SaveResult>;
  loadStreak(level: number): Promise<Streak>;
  saveStreak(level: number, s: Streak): Promise<SaveResult>;
}
