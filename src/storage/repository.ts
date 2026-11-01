import type { Profile, Settings, Streak, TourPlayerSeed } from './types';

export interface SaveRepository {
  /** null = nothing stored. `defaults` supplies every field that is missing or invalid. */
  loadSettings(defaults?: Settings): Promise<Settings | null>;
  /** null = absent or not an array (caller keeps its current players). */
  loadTourPlayers(): Promise<TourPlayerSeed[] | null>;
  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<void>;
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }>;
  saveProfiles(profiles: Profile[], activeId: string | null): Promise<void>;
  loadStreak(level: number): Promise<Streak>;
  saveStreak(level: number, s: Streak): Promise<void>;
}
