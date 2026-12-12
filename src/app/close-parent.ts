import { screenMeta } from '../config/screens';
import type { LeaderboardFrom, ProfileFrom } from '../ui/context';

export interface CloseContext {
  /** Id of the Close/Back button that was pressed. */
  button: string;
  /** Where the stats screen was opened from. */
  statsFrom: 'profile' | string;
  /** Opener of the profile, and the route of that opener's entry. */
  profileFrom: ProfileFrom;
  matchSetupRoute: string;
  /** Route of the pause list of the running match; stats opened from it return there. */
  pauseRoute: string;
  /** Opener of the leaderboard card. */
  leaderboardFrom: LeaderboardFrom;
  /** True while Close would end in the profile's own opener (no link, onboarding, Settings or live-match rule applies). */
  profileClosesToOpener: boolean;
}

/**
 * The route a Close button returns to, jumping over sibling tabs. `undefined` keeps the one-step browser Back.
 * Stats Close returns to its opener; news Close to the home entry; profile Close to the entry that opened the profile.
 * Leaderboard Back opened from the profile steps back onto the profile entry (its tab included); from the play screen it returns there, from a direct address to the lobby.
 */
/** Edit profile and All my statistics on the own card (#2325 T4) close back to the card. */
const OWN_CARD = screenMeta('m-me').path;

export function closeParent(c: CloseContext): string | undefined {
  if (c.button === 'st-back') return c.statsFrom === 'profile' ? '/profile' : c.statsFrom === 'pause' ? c.pauseRoute : c.statsFrom === 'card' ? OWN_CARD : '';
  if (c.button === 'm-news-back') return '';
  if (c.button === 'lb-back') return c.leaderboardFrom === 'profile' ? undefined : screenMeta(c.leaderboardFrom === 'play' ? 'm-sub' : 'm-online').path;
  // Profile Close leaves both tabs for the entry that opened the profile. Link, onboarding, Settings and live-match closes keep their own rules.
  if (c.button === 'pf-back' && c.profileClosesToOpener) {
    return c.profileFrom === 'step2' ? c.matchSetupRoute : c.profileFrom === 'tour' ? screenMeta('m-tour').path : c.profileFrom === 'card' ? OWN_CARD : '';
  }
  return undefined;
}
