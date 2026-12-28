import { t } from '../../i18n';
import { COLORS } from '../../data/colors';
import { CAREER_OPPONENTS, type CareerOpponent } from '../../data/career';
import { careerState } from '../../profile/career';
import type { CardOrigin } from '../router';
import type { SessionView } from '../contracts/session';

/**
 * What the play screen's career entry needs from the career (#1725), apart from the career screen, which loads when first
 * opened (#2089).
 */

/** Where the career screen was opened from: its Back lands on that home screen (#2408). */
export type CareerOrigin = Extract<CardOrigin, 'menu' | 'play'>;

/**
 * Starts a career match (the app checks the profile's progress and Purist again and refuses) and opens the career screen;
 * `from` defaults to the play screen.
 */
export interface CareerPorts { start(opponentId: string): void; open(from?: CareerOrigin): void }

/** Starts the next career opponent of the active profile: a new player's first PLAY (#2160) and Again (#3080). Without a profile or with the ladder done the career screen opens. */
export function startNextCareer(career: CareerPorts, s: Pick<SessionView, 'profile' | 'stats'>): void {
  const next = s.profile ? careerState(s.stats[s.profile.id]?.careerStep ?? 0).next : null;
  if (next) career.start(next.id); else career.open('menu');
}

/** One fixed body colour for every opponent's look: the figures compare looks, not colours. */
export const CAREER_LOOK_COLOR = COLORS.Blau[0];

/** The item that stands for an opponent's look on the play screen's small tile: its first part (head, eyes or hat first in the table). */
export const lookOf = (o: CareerOpponent): string => o.skin.parts[0] ?? '';

/**
 * The play-screen entry (#1725): `name` is its short second line (the next opponent, or "complete"), `label` the spoken
 * form ("Next: Sunny"), and `thumb` the item of the art: that opponent's look (the last boss once the career is complete).
 */
export function careerEntry(step: number): { name: string; label: string; thumb: string } {
  const next = careerState(step).next;
  if (next) return { name: t(next.nameKey), label: t('screens.career.entryNext', { name: t(next.nameKey) }), thumb: lookOf(next) };
  const done = t('screens.career.entryDone');
  return { name: done, label: done, thumb: lookOf(CAREER_OPPONENTS[CAREER_OPPONENTS.length - 1]!) };
}
