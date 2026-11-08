import { inputKey, legacyInputs, normalizeInputs, reduceInputPreferences, type InputCapabilities, type InputSelection } from '../profile/input-selection';
import { decodeProfiles, encodeProfiles, splitNestedProfiles, unsupportedProfileSchema } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings, encodeSettings, encodeTourPlayers } from './settings-codec';
import { KEYS } from './keys';
import type { SaveRepository, SaveResult } from './repository';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from '../config/types';

/** Minimal string store; implementations may throw (quota, privacy mode). */
export interface KeyValueStore {
  keys?(): string[];
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

const OK: SaveResult = { ok: true };
const LOCAL: SaveResult = { ok: false, reason: 'local' };

/** Shared repository logic over any string store. Never throws; failed writes come back as `{ ok: false, reason: 'local' }`. */
export class KvRepository implements SaveRepository {
  /** Migration split whose commit marker is not written yet; pins generated ids and serves stats until committed. */
  private pending: { profiles: Profile[]; stats: Record<string, ProfileStats> } | null = null;

  constructor(private readonly kv: KeyValueStore, private readonly genId: () => string,
    private readonly exclusive: <T>(fn: () => Promise<T>) => Promise<T> = fn => fn()) {}

  /** Capture only this device's raw legacy values before any cloud adoption. Journal, cleanup, then version marker. */
  initializeInputs(caps: InputCapabilities): Promise<SaveResult> {
    return this.exclusive(async () => {
      try {
        await this.loadProfilesUnlocked(); // existing nested-profile migration pins IDs before input migration
        if (this.pending) return LOCAL;
        const rawSettings = this.kv.get(KEYS.settings);
        const settings = decodeSettings(rawSettings, defaultSettings());
        if (settings.inputPreferences.version === 2) return OK;
        const raw = this.kv.get(KEYS.identities);
        if (settings.inputPreferences.version === 0) {
          const prefs = settings.inputPreferences;
          const profiles: unknown = JSON.parse(raw ?? '[]');
          if (!Array.isArray(profiles)) return LOCAL;
          for (const profile of profiles) {
            if (!profile || typeof profile.id !== 'string') continue;
            const key = inputKey(profile.id);
            if (prefs.deleted.includes(key)) continue;
            const old = legacyInputs(profile.device, caps);
            if (old && !prefs.recovery[key]) prefs.recovery[key] = old;
          }
          let guestRaw: unknown;
          try { const original = JSON.parse(rawSettings ?? 'null'); guestRaw = original?.devs?.[0]; } catch { /* corrupt settings carry no migration source */ }
          const guest = legacyInputs(guestRaw, caps);
          if (guest && !prefs.recovery.guest) prefs.recovery.guest = guest;
          const present = new Set(['guest', ...profiles.filter(p => p && typeof p.id === 'string').map(p => inputKey(p.id))]);
          for (const [key, value] of Object.entries(prefs.recovery)) {
            if (present.has(key) && !prefs.deleted.includes(key) && !prefs.choices[key]) prefs.choices[key] = [...value];
          }
          this.kv.set(KEYS.settings, encodeSettings(settings)); // durable recovery before destroying old fields
          if (raw !== null) this.kv.set(KEYS.identities, JSON.stringify(profiles.map(p => {
            const { device: _device, ...identity } = p;
            return identity;
          })));
          prefs.version = 1;
        }
        // v1 -> v2: one device per identity; the original list stays in the local recovery journal.
        settings.inputPreferences = reduceInputPreferences(settings.inputPreferences, caps);
        this.kv.set(KEYS.settings, encodeSettings(settings));
        return OK;
      } catch { return LOCAL; }
    });
  }

  setInputSelection(id: string | null, selection: InputSelection): Promise<SaveResult> {
    return this.exclusive(async () => {
      try {
        const normalized = normalizeInputs(selection);
        if (!normalized) return LOCAL;
        const choices = [normalized[0]]; // one device per identity
        const s = decodeSettings(this.kv.get(KEYS.settings), defaultSettings());
        s.inputPreferences.choices[inputKey(id)] = choices;
        delete s.inputPreferences.recovery[inputKey(id)];
        this.kv.set(KEYS.settings, encodeSettings(s));
        return OK;
      } catch { return LOCAL; }
    });
  }

  deleteInputSelection(id: string): Promise<SaveResult> {
    return this.exclusive(async () => {
      try { this.invalidateInputs([id]); return OK; } catch { return LOCAL; }
    });
  }

  private invalidateInputs(ids: string[]): void {
    if (!ids.length) return;
    const s = decodeSettings(this.kv.get(KEYS.settings), defaultSettings());
    for (const id of ids) {
      const key = inputKey(id);
      delete s.inputPreferences.choices[key];
      delete s.inputPreferences.recovery[key];
      if (!s.inputPreferences.deleted.includes(key)) s.inputPreferences.deleted.push(key);
    }
    this.kv.set(KEYS.settings, encodeSettings(s));
  }

  async loadSettings(defaults: Settings = defaultSettings()): Promise<Settings | null> {
    try {
      const raw = this.kv.get(KEYS.settings);
      return raw === null ? null : decodeSettings(raw, defaults);
    } catch { return null; }
  }

  async loadTourPlayers(): Promise<TourPlayerSeed[] | null> {
    try { return decodeTourPlayers(this.kv.get(KEYS.tourPlayers)); } catch { return null; }
  }

  saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> {
    return this.exclusive(async () => {
    try {
      // General settings saves may carry a stale tab's map. Only the dedicated commands change input ownership.
      const stored = this.kv.get(KEYS.settings);
      const inputPreferences = stored === null ? s.inputPreferences : decodeSettings(stored, defaultSettings()).inputPreferences;
      this.kv.set(KEYS.settings, encodeSettings({ ...s, inputPreferences }));
      this.kv.set(KEYS.tourPlayers, encodeTourPlayers(tourPlayers));
      return OK;
    } catch { return LOCAL; }
    });
  }

  /**
   * `bv.identities` present: decode, no writes. Otherwise migrate the nested `bv.profiles` / `bv.profile` (never touched again):
   * write `bv.stats.<id>` per profile, then `bv.identities` last as commit marker, so a partial failure reruns from the same source.
   */
  loadProfiles(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    return this.exclusive(() => this.loadProfilesUnlocked());
  }

  private async loadProfilesUnlocked(): Promise<{ profiles: Profile[]; activeId: string | null }> {
    try {
      const rawActive = this.kv.get(KEYS.activeProfile);
      const rawIdentities = this.kv.get(KEYS.identities);
      if (rawIdentities !== null) return decodeProfiles(rawIdentities, rawActive, this.genId);
      const rawNested = this.kv.get(KEYS.nestedProfiles), rawLegacy = this.kv.get(KEYS.legacyProfile);
      if (rawNested === null && rawLegacy === null) return { profiles: [], activeId: null };
      if (this.pending) { const { profiles } = this.pending; this.commitPending(); return decodeProfiles(encodeProfiles(profiles), rawActive, this.genId); }
      if (unsupportedProfileSchema(rawNested) || unsupportedProfileSchema(rawLegacy)) return { profiles: [], activeId: null };
      const { profiles, stats } = splitNestedProfiles(rawNested, rawLegacy, this.genId);
      this.pending = { profiles, stats };
      this.commitPending();
      return decodeProfiles(encodeProfiles(profiles), rawActive, this.genId);
    } catch { return { profiles: [], activeId: null }; }
  }

  /** Writes stats per profile, then the marker. On failure `pending` stays set and the marker absent. */
  private commitPending(): boolean {
    const p = this.pending;
    if (!p) return true;
    try {
      for (const pr of p.profiles) this.kv.set(KEYS.stats(pr.id), encodeStats(p.stats[pr.id]));
      this.kv.set(KEYS.identities, encodeProfiles(p.profiles));
      this.pending = null;
      return true;
    } catch { return false; }
  }

  saveProfiles(profiles: Profile[], activeId: string | null, previousIds?: readonly string[]): Promise<SaveResult> {
    return this.exclusive(async () => {
    try {
      // A supplied previousIds comes from the sync repository's validated read under this same storage lock.
      if (previousIds === undefined) {
        const raw = this.kv.get(KEYS.identities);
        if (unsupportedProfileSchema(raw) || (raw === null && (unsupportedProfileSchema(this.kv.get(KEYS.nestedProfiles)) || unsupportedProfileSchema(this.kv.get(KEYS.legacyProfile))))) return LOCAL;
      }
      if (!this.commitPending()) return LOCAL; // marker belongs to the migration: never commit identities over unwritten stats
      const prior = previousIds ?? decodeProfiles(this.kv.get(KEYS.identities), null, this.genId).profiles.map(p => p.id);
      this.invalidateInputs(prior.filter(id => !profiles.some(q => q.id === id)));
      const migrated = decodeSettings(this.kv.get(KEYS.settings), defaultSettings()).inputPreferences.version === 1;
      this.kv.set(KEYS.identities, migrated ? JSON.stringify(profiles.map(({ device: _device, ...p }) => p)) : encodeProfiles(profiles));
      this.kv.set(KEYS.activeProfile, activeId ?? '');
      return OK;
    } catch { return LOCAL; }
    });
  }

  async loadStats(profileId: string): Promise<ProfileStats> {
    const pend = this.pending?.stats[profileId];
    if (pend) return pend;
    try { return decodeStats(this.kv.get(KEYS.stats(profileId))); } catch { return decodeStats(null); }
  }

  async saveStats(profileId: string, s: ProfileStats): Promise<SaveResult> {
    if (this.pending?.stats[profileId]) this.pending.stats[profileId] = s;
    try { this.kv.set(KEYS.stats(profileId), encodeStats(s)); return OK; } catch { return LOCAL; }
  }

  async deleteStats(profileId: string): Promise<SaveResult> {
    try { this.kv.remove(KEYS.stats(profileId)); return OK; } catch { return LOCAL; }
  }

  async loadStreak(level: number): Promise<Streak> {
    try { return JSON.parse(this.kv.get(KEYS.streak(level)) ?? 'null') || { cur: 0, best: 0 }; } catch { return { cur: 0, best: 0 }; }
  }

  async saveStreak(level: number, s: Streak): Promise<SaveResult> {
    try { this.kv.set(KEYS.streak(level), JSON.stringify(s)); return OK; } catch { return LOCAL; }
  }
}
