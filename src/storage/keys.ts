export const KEYS = {
  settings: 'bv.settings',
  tourPlayers: 'bv.tourPlayers',
  profiles: 'bv.profiles',
  activeProfile: 'bv.activeProfile',
  legacyProfile: 'bv.profile',
  streak: (level: number) => `bv.streak.${level}`,
} as const;
