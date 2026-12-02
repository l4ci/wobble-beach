import { careerOpponent, type CareerOpponent } from '../data/career';
import { careerState } from '../profile/career';
import { visibleFeatures } from '../profile/features';
import type { Session } from './state';

/**
 * Career match context (#1725): like a weekly event, a transient choice of this match. The opponent's record supplies level,
 * personality, rules, name and look (`match-rules`, `session`); the saved ordinary settings stay untouched.
 */
export function selectCareer(session: Session, opponentId: string): void {
  if (!careerOpponent(opponentId)) throw new RangeError('Unknown career opponent');
  session.weeklyEvent = null;
  session.eventBotLevel = null;
  session.careerOpponent = opponentId;
  session.mode = 'bot';
  session.botsPrepared = false;   // the next start dresses the bot as the opponent
}

/** Ordinary mode selection, a weekly event and leaving the match discard the career context. */
export function clearCareer(session: Session): void {
  session.careerOpponent = null;
}

/** The career opponent the current bot match plays, or null outside a career match. */
export function careerMatch(session: Pick<Session, 'mode' | 'careerOpponent'>): CareerOpponent | null {
  return session.mode === 'bot' && session.careerOpponent !== null ? careerOpponent(session.careerOpponent) ?? null : null;
}

/**
 * Whether a career match against `opponentId` may start now (#1725): it needs a profile, never starts in Purist (the career
 * is hidden there, so no path may start one), and only the next or a beaten opponent of the profile's progress plays.
 */
export function careerStartable(session: Pick<Session, 'profile' | 'stats' | 'purist'>, opponentId: string): boolean {
  const p = session.profile;
  if (!p || !visibleFeatures(session).career) return false;
  const slot = careerState(session.stats[p.id]?.careerStep ?? 0).leagues.flatMap(l => l.opponents).find(o => o.opponent.id === opponentId);
  return !!slot && slot.state !== 'locked';
}
