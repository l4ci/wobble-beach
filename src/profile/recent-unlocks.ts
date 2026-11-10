/**
 * Achievements whose tier rose in this page session, per profile, most recent first.
 * Memory only: never stored, never synced, gone after a reload. Order is the list order, so no clock is needed.
 */
export interface RecentUnlocks {
  /** Marks achievement ids as just reached; within one call the given order is kept, and a repeat moves an id back to the front. */
  record(profileId: string, ids: readonly string[]): void;
  /** Ids newest first; empty for a profile without unlocks. */
  ids(profileId: string): readonly string[];
}

export function createRecentUnlocks(): RecentUnlocks {
  const byProfile = new Map<string, string[]>();
  return {
    record(profileId, ids) {
      if (!ids.length) return;
      const fresh = [...new Set(ids)];
      byProfile.set(profileId, [...fresh, ...(byProfile.get(profileId) ?? []).filter(id => !fresh.includes(id))]);
    },
    ids: profileId => byProfile.get(profileId) ?? [],
  };
}
