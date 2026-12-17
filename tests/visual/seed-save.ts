// Seeds the current save schema for browser specs: the keys come from `src/storage/keys.ts`, the values from the codecs.
// Specs never write the read-only migration source `bv.profiles`; `legacy-profiles.spec.ts` is the one spec that boots from it.

import { DEFAULT_BALL } from '../../src/data/balls';
import { KEYS } from '../../src/storage/keys';
import { encodeProfiles, splitNestedProfiles } from '../../src/storage/profile-codec';
import { decodeStats, encodeStats } from '../../src/storage/stats-codec';

/** A profile as a spec writes it: identity fields plus an optional `stats` bag (split into `bv.stats.<id>` by `seedSave`). */
export type SeedProfile = Record<string, unknown> & { id: string };

export interface SeedSaveOptions {
  profiles?: readonly SeedProfile[];
  /** Id of `bv.activeProfile`; absent leaves the key unset (the first profile is active). */
  activeId?: string;
  /** A ready `bv.settings` value; specs build it with their own defaults. */
  settings?: string;
}

const noNewId = (): string => { throw new Error('seedSave: every profile needs an id'); };

/** The localStorage entries of a save: `bv.identities`, one `bv.stats.<id>` per profile, `bv.activeProfile`, `bv.settings`. */
export function seedSave({ profiles = [], activeId, settings }: SeedSaveOptions): Record<string, string> {
  const split = splitNestedProfiles(JSON.stringify(profiles), null, noNewId);
  const save: Record<string, string> = {};
  if (settings !== undefined) save[KEYS.settings] = settings;
  if (profiles.length > 0) {
    save[KEYS.identities] = encodeProfiles(split.profiles);
    for (const profile of split.profiles) save[KEYS.stats(profile.id)] = encodeStats(split.stats[profile.id]);
  }
  if (activeId !== undefined) save[KEYS.activeProfile] = activeId;
  return save;
}

/** The profiles of a seeded save, each with its stats merged back in as `stats` (the shape `seedSave` takes). */
export function seededProfiles(save: Readonly<Record<string, string>>): SeedProfile[] {
  const identities = JSON.parse(save[KEYS.identities] ?? '[]') as SeedProfile[];
  return identities.map(identity => {
    const stored = save[KEYS.stats(identity.id)];
    return { ...identity, stats: stored === undefined ? {} : { ...decodeStats(stored, false) } };
  });
}

/**
 * Owns exactly `items` besides what every profile holds: the free colours and default ball first, the other balls it owns last
 * (the order the old-save upgrade produced).
 */
export const ownOnly = (profile: SeedProfile, items: readonly string[]): SeedProfile => {
  const held = (profile.inventory as string[]).filter(id => id.startsWith('color:') || id.startsWith('ball:'));
  const isOtherBall = (id: string) => id.startsWith('ball:') && id !== DEFAULT_BALL;
  return { ...profile, inventory: [...held.filter(id => !isOtherBall(id)), ...items, ...held.filter(isOtherBall)] };
};

/** A copy of a seeded save with every profile mapped through `edit`; the other keys stay as they are. */
export function editProfiles(save: Readonly<Record<string, string>>, edit: (profile: SeedProfile, index: number) => SeedProfile): Record<string, string> {
  const before = seededProfiles(save);
  const edited = { ...save };
  for (const profile of before) delete edited[KEYS.stats(profile.id)];
  return { ...edited, ...seedSave({ profiles: before.map((profile, index) => edit(profile, index)) }) };
}
