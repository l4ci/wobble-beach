import { decodeProfiles, encodeProfiles, splitNestedProfiles } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings, encodeSettings, encodeTourPlayers } from './settings-codec';
import { KEYS } from './keys';
import type { SaveRepository } from './repository';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from './types';

/** Minimal string store; implementations may throw (quota, privacy mode). */
export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** Shared repository logic over any string store. Never throws; failed writes are swallowed as in the legacy game. */
export class KvRepository implements SaveRepository {
  constructor(private readonly kv: KeyValueStore, private readonly genId: () => string) {}

  async loadSettings(defaults: Settings = defaultSettings()): Promise<Settings | null> {
    try {
      const raw = this.kv.get(KEYS.settings);
      return raw === null ? null : decodeSettings(raw, defaults);
    } catch { return null; }
  }

  async loadTourPlayers(): Promise<TourPlayerSeed[] | null> {
    try { return decodeTourPlayers(this.kv.get(KEYS.tourPlayers)); } catch { return null; }
  }

  async saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<void> {
    try {
      this.kv.set(KEYS.settings, encodeSettings(s));
      this.kv.set(KEYS.tourPlayers, encodeTourPlayers(tourPlayers));
    } catch { /* ignored */ }
  }

  /**
   * `bv.identities` present: decode, no writes. Otherwise migrate the nested `bv.profiles` / `bv.profile` (never touched again):
   * write `bv.stats.<id>` per profile, then `bv.identities` last as commit marker, so a partial failure reruns from the same source.
   */
  async loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    try {
      const rawActive = this.kv.get(KEYS.activeProfile);
      const rawIdentities = this.kv.get(KEYS.identities);
      if (rawIdentities !== null) return decodeProfiles(rawIdentities, rawActive, this.genId);
      const rawNested = this.kv.get(KEYS.nestedProfiles), rawLegacy = this.kv.get(KEYS.legacyProfile);
      if (rawNested === null && rawLegacy === null) return { profiles: [], activeId: null };
      const { profiles, stats } = splitNestedProfiles(rawNested, rawLegacy, this.genId);
      try {
        for (const p of profiles) this.kv.set(KEYS.stats(p.id), encodeStats(stats[p.id]));
        this.kv.set(KEYS.identities, encodeProfiles(profiles));
      } catch { /* marker missing: next load reruns the migration */ }
      return decodeProfiles(encodeProfiles(profiles), rawActive, this.genId);
    } catch { return { profiles: [], activeId: null }; }
  }

  async saveProfiles(profiles: Profile[], activeId: string | null): Promise<void> {
    try {
      this.kv.set(KEYS.identities, encodeProfiles(profiles));
      this.kv.set(KEYS.activeProfile, activeId ?? '');
    } catch { /* ignored */ }
  }

  async loadStats(profileId: string): Promise<ProfileStats> {
    try { return decodeStats(this.kv.get(KEYS.stats(profileId))); } catch { return decodeStats(null); }
  }

  async saveStats(profileId: string, s: ProfileStats): Promise<void> {
    try { this.kv.set(KEYS.stats(profileId), encodeStats(s)); } catch { /* ignored */ }
  }

  async deleteStats(profileId: string): Promise<void> {
    try { this.kv.remove(KEYS.stats(profileId)); } catch { /* ignored */ }
  }

  async loadStreak(level: number): Promise<Streak> {
    try { return JSON.parse(this.kv.get(KEYS.streak(level)) ?? 'null') || { cur: 0, best: 0 }; } catch { return { cur: 0, best: 0 }; }
  }

  async saveStreak(level: number, s: Streak): Promise<void> {
    try { this.kv.set(KEYS.streak(level), JSON.stringify(s)); } catch { /* ignored */ }
  }
}
