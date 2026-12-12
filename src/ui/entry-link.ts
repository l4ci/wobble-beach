import { getLang } from '../i18n';
import { languageFromPath, langPath } from '../i18n/registry';

/**
 * The address of this page's entry in the current language, for links a player hands on (a room invitation, a profile link):
 * a language entry becomes the current language's, a custom `index.html` mount used by embedded hosts and built-app
 * harnesses stays as it is. No query, no fragment.
 */
export function entryLink(loc: Pick<Location, 'origin' | 'pathname'>): string {
  const previous = languageFromPath(loc.pathname), next = langPath(getLang());
  const rootEntry = previous !== null && loc.pathname === `${langPath(previous)}index.html`;
  const path = loc.pathname === '/' || rootEntry ? next
    : previous && loc.pathname.endsWith(langPath(previous)) ? loc.pathname.slice(0, -langPath(previous).length) + next : loc.pathname;
  return `${loc.origin}${path}`;
}

/** The address of the public profile `publicId` (#2325), as the leaderboard and replays open it. */
export const profileLink = (loc: Pick<Location, 'origin' | 'pathname'>, publicId: string): string => `${entryLink(loc)}#/p/${publicId}`;
