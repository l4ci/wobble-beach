import { decodeProfiles, encodeProfiles } from './profile-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings, encodeSettings, encodeTourPlayers } from './settings-codec';
import { KEYS } from './keys';
import type { SaveRepository } from './repository';
import type { Profile, Settings, Streak, TourPlayerSeed } from './types';

/** Minimal string store; implementations may throw (quota, privacy mode). */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

const newId = (): string => Math.random().toString(36).slice(2, 10);

/** Shared repository logic over any string store. Never throws; failed writes are swallowed as in the legacy game. */
export class KvRepository implements SaveRepository {
  constructor(private readonly kv: KeyValueStore, private readonly genId: () => string = newId) {}

  async loadSettings(defaults: Settings = defaultSettings()): Promise<Settings | null> {
    try {
      const raw = this.kv.get(KEYS.settings);
      return raw === null ? null : decodeSettings(raw, defaults);
    } catch { return null; }
  }

  async loadTourPlayers(): Promise<TourPlayerSeed[]> {
    try { return decodeTourPlayers(this.kv.get(KEYS.tourPlayers)); } catch { return []; }
  }

  async saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<void> {
    try {
      this.kv.set(KEYS.settings, encodeSettings(s));
      this.kv.set(KEYS.tourPlayers, encodeTourPlayers(tourPlayers));
    } catch { /* ignored */ }
  }

  async loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    try {
      return decodeProfiles(this.kv.get(KEYS.profiles), this.kv.get(KEYS.legacyProfile), this.kv.get(KEYS.activeProfile), this.genId);
    } catch { return { profiles: [], activeId: null }; }
  }

  async saveProfiles(profiles: Profile[], activeId: string | null): Promise<void> {
    try {
      this.kv.set(KEYS.profiles, encodeProfiles(profiles));
      this.kv.set(KEYS.activeProfile, activeId ?? '');
    } catch { /* ignored */ }
  }

  async loadStreak(level: number): Promise<Streak> {
    try { return JSON.parse(this.kv.get(KEYS.streak(level)) as string) || { cur: 0, best: 0 }; } catch { return { cur: 0, best: 0 }; }
  }

  async saveStreak(level: number, s: Streak): Promise<void> {
    try { this.kv.set(KEYS.streak(level), JSON.stringify(s)); } catch { /* ignored */ }
  }
}
