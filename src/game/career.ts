import { careerOpponent, type CareerOpponent } from '../data/career';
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
