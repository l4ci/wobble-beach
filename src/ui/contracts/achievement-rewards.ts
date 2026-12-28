import type { AchievementRewardTiers } from '@wobble/shared/protocol';

/** The server's achievement reward tiers of the active scope (account, profile, economy mode), cached by one owner (#1950). */
export interface AchievementRewardsUi {
  /** The reported achievements are joined into both tier maps (#2937). undefined: the profile's economy is local, so no server tiers apply; null: no reply yet, or the server's answer is unknown. */
  tiers(profileId: string): AchievementRewardTiers | null | undefined;
  /**
   * Starts a read unless one is in flight or a failed read's minute wait is active. `missing` reuses known tiers;
   * `refresh` replaces them with a minute floor; `reset` invalidates the reply and any read in flight for a real change.
   */
  load(profileId: string, when?: 'missing' | 'refresh' | 'reset'): void;
  /** Called when a reply lands; the screens repaint without reading again. */
  subscribe(fn: () => void): () => void;
}
