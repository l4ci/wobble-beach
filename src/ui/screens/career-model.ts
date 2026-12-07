import { t } from '../../i18n';
import { COLORS } from '../../data/colors';
import { CAREER_OPPONENTS, type CareerOpponent } from '../../data/career';
import { careerState } from '../../profile/career';

/**
 * What the play screen's career entry needs from the career (#1725), apart from the career screen, which loads when first
 * opened (#2089).
 */

/** Starts a career match (the app checks the profile's progress and Purist again and refuses) and opens the career screen. */
export interface CareerPorts { start(opponentId: string): void; open(): void }

/** One fixed body colour for every opponent's look: the thumbs compare looks, not colours. */
export const CAREER_LOOK_COLOR = COLORS.Blau[0];

/** The item that stands for an opponent's look: its first part (head, eyes or hat first in the table). */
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
