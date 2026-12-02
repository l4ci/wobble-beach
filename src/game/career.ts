import { careerIndex, careerOpponent, type CareerOpponent } from '../data/career';
import { careerState, clampCareerStep } from '../profile/career';
import { visibleFeatures } from '../profile/features';
import type { Session } from './state';
import { botVariant } from './match-variant';

/**
 * Career match context (#1725): like a weekly event, a transient choice of this match. The opponent's record supplies level,
 * personality, rules, name and look (`match-rules`, `session`); the saved ordinary settings stay untouched.
 */
export function selectCareer(session: Session, opponentId: string): void {
  if (!careerOpponent(opponentId)) throw new RangeError('Unknown career opponent');
  session.matchVariant = { kind: 'career', opponent: opponentId };   // replaces a weekly event
  session.mode = 'bot';
  session.botsPrepared = false;   // the next start dresses the bot as the opponent
}

/** The career opponent the current bot match plays, or null outside a career match. */
export function careerMatch(session: Pick<Session, 'mode' | 'matchVariant'>): CareerOpponent | null {
  const v = botVariant(session);
  return v?.kind === 'career' ? careerOpponent(v.opponent) ?? null : null;
}

/**
 * Whether a career match against `opponentId` may start now (#1725): it needs a profile, never starts in Purist (the career
 * is hidden there, so no path may start one), and only the next or a beaten opponent of the profile's progress plays.
 */
export function careerStartable(session: Pick<Session, 'profile' | 'stats' | 'purist'>, opponentId: string): boolean {
  const p = session.profile;
  if (!p || !visibleFeatures(session).career) return false;
  const index = careerIndex(opponentId);
  return index >= 0 && index <= clampCareerStep(session.stats[p.id]?.careerStep ?? 0);
}

/**
 * Before "New round" after a career match (#1836): the rematch plays the profile's current next opponent, so a won step climbs
 * the ladder and a loss or a beaten opponent's replay meets the next one. A complete career (no next opponent) keeps the opponent
 * just played. Outside a career match nothing changes.
 */
export function climbCareer(session: Session): void {
  const played = careerMatch(session), p = session.profile;
  if (!played || !p) return;
  const next = careerState(session.stats[p.id]?.careerStep ?? 0).next;
  if (next && next.id !== played.id && careerStartable(session, next.id)) selectCareer(session, next.id);
}

/** A career match after which the ladder has no next opponent (#1852): "New round" opens the career screen instead of a match. */
export function careerComplete(session: Session): boolean {
  const p = session.profile;
  return !!careerMatch(session) && !!p && careerState(session.stats[p.id]?.careerStep ?? 0).next === null;
}
