export const KEYS = {
  settings: 'bv.settings',
  tourPlayers: 'bv.tourPlayers',
  /** Identity list (Profile[]); written by saveProfiles and by the one-time migration (commit marker). */
  identities: 'bv.identities',
  activeProfile: 'bv.activeProfile',
  stats: (id: string) => `bv.stats.${id}`,
  /** Read-only migration sources; never written, stripped or removed (a reverted build still reads them). */
  nestedProfiles: 'bv.profiles',
  legacyProfile: 'bv.profile',
  streak: (level: number) => `bv.streak.${level}`,
  /** Sync outbox (dirty documents); device-local metadata, never synced itself. */
  sync: 'bv.sync',
} as const;
