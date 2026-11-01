import { decodeProfiles, encodeProfiles, splitNestedProfiles } from './profile-codec';
import { decodeStats, encodeStats } from './stats-codec';
import { decodeSettings, decodeTourPlayers, defaultSettings, encodeSettings, encodeTourPlayers } from './settings-codec';
import { KEYS } from './keys';
import type { SaveRepository, SaveResult } from './repository';
import type { DocKey } from './sync-protocol';
import type { Profile, ProfileStats, Settings, Streak, TourPlayerSeed } from './types';

/** Minimal string store; implementations may throw (quota, privacy mode). */
export interface KeyValueStore {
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

  async saveSettings(s: Settings, tourPlayers: TourPlayerSeed[]): Promise<SaveResult> {
    try {
      this.kv.set(KEYS.settings, encodeSettings(s));
      this.kv.set(KEYS.tourPlayers, encodeTourPlayers(tourPlayers));
      return OK;
    } catch { return LOCAL; }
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
      if (this.pending) { const { profiles } = this.pending; this.commitPending(); return decodeProfiles(encodeProfiles(profiles), rawActive, this.genId); }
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

  async saveProfiles(profiles: Profile[], activeId: string | null): Promise<SaveResult> {
    try {
      if (!this.commitPending()) return LOCAL; // marker belongs to the migration: never commit identities over unwritten stats
      this.kv.set(KEYS.identities, encodeProfiles(profiles));
      this.kv.set(KEYS.activeProfile, activeId ?? '');
      return OK;
    } catch { return LOCAL; }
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

  /**
   * Raw presence of a synced document for the cloud layer: decided by the stored key, never by decoded defaults.
   * Throws when the store cannot be read. A profile is present when `bv.identities` (or an uncommitted migration) lists it.
   */
  hasDoc(key: DocKey): boolean {
    const i = key.indexOf(':');
    const kind = key.slice(0, i), id = key.slice(i + 1);
    if (kind === 'stats') return this.kv.get(KEYS.stats(id)) !== null || !!this.pending?.stats[id];
    if (kind === 'streak') return this.kv.get(KEYS.streak(Number(id))) !== null;
    const raw = this.kv.get(KEYS.identities);
    const list = raw !== null ? decodeProfiles(raw, null, this.genId).profiles : this.pending?.profiles ?? [];
    return list.some(p => p.id === id);
  }

  async loadStreak(level: number): Promise<Streak> {
    try { return JSON.parse(this.kv.get(KEYS.streak(level)) ?? 'null') || { cur: 0, best: 0 }; } catch { return { cur: 0, best: 0 }; }
  }

  async saveStreak(level: number, s: Streak): Promise<SaveResult> {
    try { this.kv.set(KEYS.streak(level), JSON.stringify(s)); return OK; } catch { return LOCAL; }
  }
}
