import { inputKey, legacyInputs, reduceInputPreferences, type InputCapabilities } from '../profile/input-selection';
import { omitDevice } from './profile-codec';
import { decodeSettings, defaultSettings } from './settings-codec';
import type { Settings } from '../config/types';

export interface InputMigration {
  /** Settings already at version 2: nothing to write. */
  upToDate: boolean;
  /** Version-0 source only: settings carrying the recovery journal, written before the old fields are destroyed. */
  journal: Settings | null;
  /** Identity list without `device`, to write after the journal; null when none is stored or nothing to clean. */
  identities: unknown[] | null;
  /** Final version-2 settings. */
  settings: Settings;
}

/**
 * Pure input-preference migration over the raw stored settings and identity list (v0 -> v1 recovery journal, v1 -> v2 one
 * device per identity). null = the identity list is unreadable, so nothing may be migrated.
 */
export function migrateInputs(rawSettings: unknown, rawIdentities: unknown, caps: InputCapabilities): InputMigration | null {
  const settings = decodeSettings(typeof rawSettings === 'string' ? rawSettings : null, defaultSettings());
  const prefs = settings.inputPreferences;
  if (prefs.version === 2) return { upToDate: true, journal: null, identities: null, settings };
  let journal: Settings | null = null;
  let identities: unknown[] | null = null;
  if (prefs.version === 0) {
    let profiles: unknown;
    try { profiles = JSON.parse(typeof rawIdentities === 'string' ? rawIdentities : '[]'); } catch { return null; }
    if (!Array.isArray(profiles)) return null;
    for (const profile of profiles) {
      if (!profile || typeof profile.id !== 'string') continue;
      const key = inputKey(profile.id);
      if (prefs.deleted.includes(key)) continue;
      const old = legacyInputs(profile.device, caps);
      if (old && !prefs.recovery[key]) prefs.recovery[key] = old;
    }
    let guestRaw: unknown;
    try { const original = JSON.parse(typeof rawSettings === 'string' ? rawSettings : 'null'); guestRaw = original?.devs?.[0]; } catch { /* corrupt settings carry no migration source */ }
    const guest = legacyInputs(guestRaw, caps);
    if (guest && !prefs.recovery.guest) prefs.recovery.guest = guest;
    const present = new Set(['guest', ...profiles.filter(p => p && typeof p.id === 'string').map(p => inputKey(p.id))]);
    for (const [key, value] of Object.entries(prefs.recovery)) {
      if (present.has(key) && !prefs.deleted.includes(key) && !prefs.choices[key]) prefs.choices[key] = [...value];
    }
    journal = structuredClone(settings);
    if (typeof rawIdentities === 'string') identities = profiles.map(omitDevice);
    prefs.version = 1;
  }
  settings.inputPreferences = reduceInputPreferences(prefs, caps);
  return { upToDate: false, journal, identities, settings };
}
